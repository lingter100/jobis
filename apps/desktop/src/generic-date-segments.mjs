/**
 * 년·월·일 조각 칸으로 나뉜 날짜 입력(2026-11-14 토스 재직 기간).
 * 조각 칸(role=spinbutton)은 이름이 '년'·'월'·'일'뿐이라 모델이 어느 날짜인지 알 수 없고, 한 칸에 날짜 전체를 넣을 수도 없다.
 * 같은 날짜의 조각 묶음을 하나의 날짜 칸으로 보여 주고(첫 조각이 대표), 승인한 날짜를 조각별로 넣는다.
 * 값은 'YYYY-MM-DD'(일 조각이 없으면 'YYYY-MM')로 읽는다. 일부만 찬 날짜는 승인 값과 같다고 보지 않는다.
 */

/** 브라우저 안에서 실행: 이 조각이 속한 날짜 묶음. 년으로 시작하는 2~3개 조각만 묶음으로 본다. */
function dateSegmentGroup(element){
  const partOf=node=>{const label=(node.getAttribute('aria-label')||'').trim().toLowerCase();
    return /^(년|연도|year|yyyy)$/.test(label)?'year':/^(월|month|mm)$/.test(label)?'month':/^(일|day|dd)$/.test(label)?'day':null;};
  if(element.getAttribute('role')!=='spinbutton'||!partOf(element))return null;
  for(let box=element.parentElement,depth=0;box&&depth<6;box=box.parentElement,depth++){
    const spins=[...box.querySelectorAll('[role="spinbutton"]')];
    if(spins.length<2)continue;
    const parts=spins.map(partOf);
    if(spins.length>3||parts.some(part=>!part)||new Set(parts).size!==parts.length||parts[0]!=='year'||!spins.includes(element))return null;
    return {box,spins,parts};
  }
  return null;
}

/** 브라우저 안에서 실행: 조각 묶음의 대표 이름·순서·현재 값. 조각 칸이 아니면 null. */
function describeSegments(element){
  const group=dateSegmentGroup(element);if(!group)return null;
  const number=node=>{const now=node.getAttribute('aria-valuenow');return now!==null&&/^\d{1,4}$/.test(now)?Number(now):null;};
  const values=group.spins.map(number);
  const pad=(value,size)=>String(value).padStart(size,'0');
  const value=values.every(item=>item===null)?'':values.every(item=>item!==null)?
    values.map((item,index)=>pad(item,group.parts[index]==='year'?4:2)).join('-'):
    'partial:'+values.map(item=>item===null?'':item).join('-');
  // 이름표: 묶음 위쪽에서 처음 만나는 label. 같은 이름표 아래 날짜가 둘이면 시작일·종료일로 가른다.
  let label='',siblings=[group.box];
  for(let node=group.box,depth=0;node&&depth<9;node=node.parentElement,depth++){
    // 묶음을 감싼 요소가 스스로 이름을 가지면(role=group의 aria-label 등) 그 이름을 쓴다.
    const own=(node.getAttribute('aria-label')||'').replace(/s+/g,' ').trim();
    if(own){label=own;break;}
    const found=node.querySelector('label');
    if(!found)continue;
    label=(found.innerText||found.textContent||'').replace(/\s+/g,' ').trim();
    const boxes=[];for(const spin of node.querySelectorAll('[role="spinbutton"]')){const other=dateSegmentGroup(spin);if(other&&!boxes.includes(other.box))boxes.push(other.box);}
    siblings=boxes.length?boxes:[group.box];break;
  }
  const position=siblings.indexOf(group.box),total=siblings.length;
  // 기간의 두 날짜는 시작일·종료일로 가른다. 재직·재학 기간은 이력에서 쓰는 이름(입사일·퇴사일, 입학일·졸업일)을 함께 적어
  // 어느 승인 값인지 가릴 수 있게 한다(2026-11-14 토스: '재직 기간 종료일'을 퇴사일과 잇지 못해 확인 필요로 남음).
  const pair=/재직|근무|경력/.test(label)?['입사일','퇴사일']:/재학|학력|학교/.test(label)?['입학일','졸업일']:null;
  const suffix=total===2?(position===0?' 시작일':' 종료일')+(pair?' ('+pair[position]+')':''):total>2?' '+(position+1):'';
  return {first:group.spins[0]===element,parts:group.parts,name:((label||'날짜')+suffix).slice(0,200),value};
}

const SOURCE=`const dateSegmentGroup=${dateSegmentGroup.toString()};const describeSegments=${describeSegments.toString()};`;
/** handle.evaluate에 넘기는 독립 함수. */
export const describeDateSegments=new Function('element',SOURCE+'return describeSegments(element);');
/** 브라우저 안에서 실행: 이 날짜 칸 영역에 보이는 오류 표시(오류로 표시된 요소 수와 거절 문구). 칸 이름표와 입력 조각의 글자는 빼고 본다. */
const fieldComplaints=new Function('element',SOURCE+`const group=dateSegmentGroup(element);if(!group)return [];
  let area=group.box;for(let depth=0;area.parentElement&&depth<9&&!area.querySelector('label');depth++)area=area.parentElement;
  // 시작일~종료일처럼 한 칸에 날짜가 둘이면, 아직 비어 있는 날짜가 있는 동안의 오류 표시는 "덜 채웠다"는 뜻이라 판정하지 않는다.
  if([...area.querySelectorAll('[role="spinbutton"]')].some(node=>!node.hasAttribute('aria-valuenow')))return [];
  const found=[];if(area.querySelector('[aria-invalid="true"]'))found.push('aria-invalid');
  for(const node of area.querySelectorAll('*')){
    if(node.children.length||node.closest('label,[role="spinbutton"],[role="dialog"]')||node.checkVisibility?.()===false)continue;
    const text=(node.innerText||node.textContent||'').replace(/\\s+/g,' ').trim();
    if(text.length>=4&&text.length<=80&&/필수|입력해|입력하세요|올바르지|유효하지|확인해|선택해|required|invalid|must\\s/i.test(text))found.push(text);
  }
  return found;`);
const segmentAt=new Function('element','index',SOURCE+'const group=dateSegmentGroup(element);return group?group.spins[index]??null:null;');

/** 대표 조각의 관찰 메타를 날짜 칸으로 바꾼다. 조각 묶음이 아니면 null. */
export function dateSegmentsMeta(rawMeta,segments){
  return segments?{...rawMeta,role:'textbox',type:'date',name:segments.name,state:segments.value,dateSegments:true}:null;
}

/**
 * 사람이 적는 여러 표기의 날짜를 'YYYY-MM-DD'(일이 없으면 'YYYY-MM')로 읽는다. 읽지 못하면 null.
 * 받는 표기: 2023-03-02, 2023.3.2, 2023/03/02, 2023년 3월 2일, 20230302, 2023-03, 2023년 3월, 202303.
 * 연도를 두 자리로 줄인 표기와 월·일이 범위를 벗어난 값은 받지 않는다(추측하지 않는다).
 */
export function normalizeDateText(text){
  const raw=String(text??'').trim();
  const matched=/^(\d{4})\s*(?:[-./]|년)\s*(\d{1,2})\s*(?:(?:[-./]|월)\s*(\d{1,2})\s*일?|월)?\.?$/.exec(raw)??/^(\d{4})(\d{2})(\d{2})?$/.exec(raw);
  if(!matched)return null;
  const year=Number(matched[1]),month=Number(matched[2]),day=matched[3]===undefined?null:Number(matched[3]);
  if(year<1900||year>2100||month<1||month>12)return null;
  if(day!==null&&(day<1||day>new Date(year,month,0).getDate()))return null;
  return matched[1]+'-'+String(month).padStart(2,'0')+(day===null?'':'-'+String(day).padStart(2,'0'));
}

/** 브라우저 안에서 실행: 이 날짜 칸이 연 달력 창을 읽거나(연·월 제목), 지시한 한 가지를 누른다. 눌렀으면 true. */
function calendarStep(element,order){
  const visible=node=>node.checkVisibility?.()!==false&&node.getClientRects().length>0;
  const dialogs=[...element.ownerDocument.querySelectorAll('[role="dialog"]')].filter(visible);
  const dialog=dialogs.at(-1);if(!dialog)return order?false:null;
  const text=node=>(node.innerText||node.textContent||'').replace(/\s+/g,' ').trim();
  const buttons=[...dialog.querySelectorAll('button,[role="button"],[role="gridcell"]')].filter(visible);
  const usable=node=>!node.disabled&&node.getAttribute('aria-disabled')!=='true';
  const named=pattern=>buttons.find(node=>usable(node)&&pattern.test(node.getAttribute('aria-label')||text(node)));
  if(!order){
    // 제목: "2026년 11월", "2026.11", "November 2026"은 받지 않는다(숫자 표기만).
    const title=[...dialog.querySelectorAll('span,div,h2,h3,button')].map(text).map(value=>/^(\d{4})\s*(?:년|[.\-/])\s*(\d{1,2})\s*월?$/.exec(value)).find(Boolean);
    return {year:title?Number(title[1]):null,month:title?Number(title[2]):null,
      years:[...dialog.querySelectorAll('[role="option"]')].filter(option=>/^\d{4}$/.test(text(option))).length};
  }
  if(order.year){const option=[...dialog.querySelectorAll('[role="option"]')].find(node=>text(node)===String(order.year));
    if(!option)return false;option.scrollIntoView({block:'center'});option.click();return true;}
  if(order.move){const target=named(order.move<0?/^(이전|이전 달|previous|prev)/i:/^(다음|다음 달|next)/i);if(!target)return false;target.click();return true;}
  if(order.day){
    // 날짜 단추에는 앞뒤 달의 날짜가 섞여 있다. 이번 달의 1일부터 세어 고른다.
    const days=buttons.filter(node=>/^\d{1,2}$/.test(text(node)));const first=days.findIndex(node=>text(node)==='1');
    const target=first<0?null:days[first+order.day-1];
    if(!target||text(target)!==String(order.day)||!usable(target))return false;target.click();return true;}
  if(order.confirm){const target=named(/^(확인|적용|선택 완료|ok|done|apply)$/i);if(target)target.click();return !!target;}
  return false;
}

/**
 * 조각에 숫자를 넣어도 사이트가 받아들이지 않을 때, 그 칸이 여는 달력에서 연·월·일을 눌러 고른다.
 * 연도 목록이 있으면 연도를 고르고, 이전·다음으로 달을 맞춘 뒤 날짜를 누르고 확인이 있으면 누른다. 고르지 못하면 false.
 */
export async function pickDateFromCalendar(page,handle,wanted){
  const year=Number(wanted.year),month=Number(wanted.month),day=Number(wanted.day);
  if(!year||!month||!day)return false;
  const first=(await handle.evaluateHandle(segmentAt,0)).asElement();if(!first)return false;
  try{await first.click({timeout:5000});}finally{await first.dispose().catch(()=>{});}
  let seen=null;
  for(let count=0;count<8&&!(seen=await handle.evaluate(calendarStep,null))?.year;count++)await page.waitForTimeout(200);
  if(!seen?.year)return false;
  if(seen.year!==year&&seen.years){await handle.evaluate(calendarStep,{year});await page.waitForTimeout(350);seen=await handle.evaluate(calendarStep,null);}
  // 연도 목록이 없거나 달이 다르면 이전·다음으로 맞춘다. 화면이 바뀌지 않으면 그만둔다.
  for(let count=0;count<60&&seen?.year&&(seen.year!==year||seen.month!==month);count++){
    const behind=seen.year*12+seen.month<year*12+month;
    if(!await handle.evaluate(calendarStep,{move:behind?1:-1}))return false;
    await page.waitForTimeout(220);
    const next=await handle.evaluate(calendarStep,null);
    if(!next?.year||next.year===seen.year&&next.month===seen.month)return false;
    seen=next;
  }
  if(seen?.year!==year||seen.month!==month)return false;
  if(!await handle.evaluate(calendarStep,{day}))return false;
  await page.waitForTimeout(250);
  await handle.evaluate(calendarStep,{confirm:true});
  await page.waitForTimeout(300);
  return true;
}

/**
 * 승인한 날짜(YYYY-MM-DD 또는 YYYY-MM)를 조각별로 넣고, 넣은 뒤 읽은 값이 같을 때만 끝낸다.
 * 일 조각이 있는데 승인 값에 일이 없으면 넣지 않는다(일을 지어내지 않는다).
 */
export async function fillDateSegments(page,handle,text){
  const matched=/^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(normalizeDateText(text)??'');
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  if(!matched)fail('WEB_ACTION_MATERIAL_UNCERTAIN');
  const info=await handle.evaluate(describeDateSegments);
  if(!info?.first)fail('PC_GENERIC_ELEMENT_CHANGED');
  const wanted={year:matched[1],month:matched[2].padStart(2,'0'),day:matched[3]?.padStart(2,'0')};
  if(info.parts.some(part=>!wanted[part]))fail('WEB_ACTION_MATERIAL_UNCERTAIN');
  // 넣기 전에 이미 보이던 안내·오류 문구. 넣은 뒤 새로 생긴 것만 사이트의 거절로 본다.
  const baseline=(await handle.evaluate(fieldComplaints).catch(()=>null))??[];
  for(const [index,part] of info.parts.entries()){
    const segment=(await handle.evaluateHandle(segmentAt,index)).asElement();
    if(!segment)fail('PC_GENERIC_ELEMENT_CHANGED');
    try{
      await segment.click({timeout:5000});
      // 이미 든 숫자가 있을 때만 지운다. 빈 조각에서 지우기를 누르면 앞 조각으로 넘어가 그 값을 지우는 화면이 있다
      // (2026-11-14 토스: 월·일 조각의 지우기가 년·월을 지워 날짜가 어긋남).
      for(let count=0;count<4&&await segment.evaluate(node=>node.hasAttribute('aria-valuenow'));count++){
        await segment.focus();await page.keyboard.press('Backspace');}
      await segment.focus();
      await page.keyboard.type(wanted[part],{delay:40});
    }finally{await segment.dispose().catch(()=>{});}
  }
  await page.waitForTimeout(150);
  const expected=info.parts.map(part=>wanted[part]).join('-');
  const frame=await handle.ownerFrame().catch(()=>null);
  const order=await handle.evaluate(element=>[...element.ownerDocument.querySelectorAll('[role="spinbutton"]')].indexOf(element)).catch(()=>-1);
  // 화면이 조각 칸을 새로 그리면 처음 잡은 요소가 사라진다. 그때는 문서 안 순서로 다시 찾아 읽는다.
  const onLive=async task=>{
    if(await handle.evaluate(element=>element.isConnected).catch(()=>false))return task(handle);
    const again=frame&&order>=0?(await frame.evaluateHandle(index=>document.querySelectorAll('[role="spinbutton"]')[index]??null,order)).asElement():null;
    if(!again)return null;
    try{return await task(again);}finally{await again.dispose().catch(()=>{});}
  };
  const opened=()=>onLive(node=>node.evaluate(element=>!!element.closest('[aria-haspopup="dialog"][aria-expanded="true"],[aria-haspopup="true"][aria-expanded="true"]'))).catch(()=>false);
  // 조각에 입력하면 날짜 선택 창(달력·연도 목록)이 함께 열리는 화면이 있다. 그 창을 Escape로 닫으면 "취소"가 되어
  // 넣은 날짜가 버려진다(2026-11-14 토스 재직 기간: 숫자는 보이는데 '필수 입력 항목입니다'로 표시되고 연도가 바뀜).
  // 창의 확인 단추를 눌러 확정하고, 확인 단추가 없으면 Enter로 확정한다. 그래도 창이 남으면 그때 닫는다.
  const settle=async()=>{
    if(await opened()){
      if(!await onLive(node=>node.evaluate(calendarStep,{confirm:true})).catch(()=>false))await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
    }
    for(let count=0;count<2&&await opened();count++){await page.keyboard.press('Escape');await page.waitForTimeout(200);}
    // 칸에서 나와야 사이트가 값을 검사한다. 나온 뒤 새로 생긴 오류 표시가 있으면 받아들이지 않은 것이다.
    await frame?.evaluate(()=>document.activeElement?.blur?.()).catch(()=>{});
    await page.waitForTimeout(350);
    const value=(await onLive(node=>node.evaluate(describeDateSegments)).catch(()=>null))?.value;
    const complaints=(await onLive(node=>node.evaluate(fieldComplaints)).catch(()=>null))??[];
    return {value,rejected:complaints.some(text=>!baseline.includes(text))};
  };
  let state=await settle();
  // 숫자 입력을 받아들이지 않는 날짜 칸이면(값이 다르거나 오류 표시가 새로 생김) 달력에서 직접 고른다.
  if((state.value!==expected||state.rejected)&&wanted.day&&info.parts.includes('day')){
    await onLive(node=>pickDateFromCalendar(page,node,wanted)).catch(()=>false);
    state=await settle();
  }
  // 값이 같고 사이트의 오류 표시도 없을 때만 넣은 것으로 본다.
  if(state.value!==expected||state.rejected)fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
  return expected;
}

/** 승인 원문을 이 날짜 칸의 표시 형식으로 바꾼다(일 조각이 없으면 연-월까지만). 형식이 맞지 않으면 원문 그대로. */
export function dateSegmentsText(text,parts){
  const matched=/^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(normalizeDateText(text)??'');
  if(!matched)return text;
  const wanted={year:matched[1],month:matched[2].padStart(2,'0'),day:matched[3]?.padStart(2,'0')};
  return parts.every(part=>wanted[part])?parts.map(part=>wanted[part]).join('-'):text;
}
