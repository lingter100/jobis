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
const segmentAt=new Function('element','index',SOURCE+'const group=dateSegmentGroup(element);return group?group.spins[index]??null:null;');

/** 대표 조각의 관찰 메타를 날짜 칸으로 바꾼다. 조각 묶음이 아니면 null. */
export function dateSegmentsMeta(rawMeta,segments){
  return segments?{...rawMeta,role:'textbox',type:'date',name:segments.name,state:segments.value,dateSegments:true}:null;
}

/**
 * 승인한 날짜(YYYY-MM-DD 또는 YYYY-MM)를 조각별로 넣고, 넣은 뒤 읽은 값이 같을 때만 끝낸다.
 * 일 조각이 있는데 승인 값에 일이 없으면 넣지 않는다(일을 지어내지 않는다).
 */
export async function fillDateSegments(page,handle,text){
  const matched=/^(\d{4})[-.](\d{1,2})(?:[-.](\d{1,2}))?$/.exec(String(text).trim());
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  if(!matched)fail('WEB_ACTION_MATERIAL_UNCERTAIN');
  const info=await handle.evaluate(describeDateSegments);
  if(!info?.first)fail('PC_GENERIC_ELEMENT_CHANGED');
  const wanted={year:matched[1],month:matched[2].padStart(2,'0'),day:matched[3]?.padStart(2,'0')};
  if(info.parts.some(part=>!wanted[part]))fail('WEB_ACTION_MATERIAL_UNCERTAIN');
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
  // 조각에 입력하면 날짜 선택 창(달력·연도 목록)이 함께 열리는 화면이 있다. 열린 채 두면 다음 관찰에 선택지 수백 개가 섞인다
  // (2026-11-14 토스: PC_GENERIC_OBSERVATION_TOO_LARGE). 이 날짜 칸이 연 창만 Escape로 닫는다.
  const opened=()=>handle.evaluate(element=>!!element.closest('[aria-haspopup="dialog"][aria-expanded="true"],[aria-haspopup="true"][aria-expanded="true"]')).catch(()=>false);
  for(let count=0;count<2&&await opened();count++){await page.keyboard.press('Escape');await page.waitForTimeout(200);}
  const after=await handle.evaluate(describeDateSegments);
  const expected=info.parts.map(part=>wanted[part]).join('-');
  if(after?.value!==expected)fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
  return expected;
}

/** 승인 원문을 이 날짜 칸의 표시 형식으로 바꾼다(일 조각이 없으면 연-월까지만). 형식이 맞지 않으면 원문 그대로. */
export function dateSegmentsText(text,parts){
  const matched=/^(\d{4})[-.](\d{1,2})(?:[-.](\d{1,2}))?$/.exec(String(text).trim());
  if(!matched)return text;
  const wanted={year:matched[1],month:matched[2].padStart(2,'0'),day:matched[3]?.padStart(2,'0')};
  return parts.every(part=>wanted[part])?parts.map(part=>wanted[part]).join('-'):text;
}
