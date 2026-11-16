/**
 * 달력을 여는 단추로만 날짜를 받는 칸(2026-11-16 그리팅 생년월일·재학기간).
 * 칠 수 있는 칸이 없고 'Open calendar' 단추(aria-haspopup=grid) 하나뿐이라, 달력을 열어 달을 맞추고 날짜를 눌러야 값이 들어간다.
 * 단추를 하나의 날짜 칸으로 보여 주고(이름은 묶음 이름표, 값은 단추에 보이는 날짜), 승인한 날짜를 달력에서 골라 넣는다.
 * 일 단위 달력과 연-월 선택판을 모두 다룬다. 연-월 선택판에는 승인 날짜의 연·월까지만 넣는다(일을 지어내지 않고, 버리기만 한다).
 * 년·월·일 조각 칸의 달력(generic-date-segments.mjs의 pickDateFromCalendar)과는 창의 생김새가 달라 따로 둔다.
 *
 * 기간을 단추 하나로 받는 칸(활동기간·이수기간)은 같은 단추를 '시작일'·'종료일' 두 칸으로 보여 준다. 그 달력은 빈 칸에서 처음 누른 날짜가
 * 시작(창이 열린 채 남음), 시작만 있을 때 누른 날짜가 종료(창이 닫힘), 둘 다 있을 때 누른 날짜가 새 시작이다.
 */

/** 브라우저 안에서 실행: 달력 단추를 날짜 칸으로 설명한다. 달력 단추가 아니면 null. part가 'end'면 기간 단추의 종료일 쪽을 설명한다. */
export function describeCalendarTrigger(element,part){
  const trigger=node=>node.getAttribute('aria-haspopup')==='grid'&&(node.tagName==='BUTTON'||node.getAttribute('role')==='button');
  if(!trigger(element)){
    // 기간 단추의 종료일 쪽은 단추를 감싼 요소로 내놓는다(같은 요소를 두 칸으로 쓰면 칸의 신원이 섞인다). 그 안의 단추를 읽는다.
    const inner=element.querySelectorAll('[aria-haspopup="grid"]');
    if(part!=='end'||inner.length!==1||!trigger(inner[0]))return null;
    element=inner[0];
  }
  const norm=value=>String(value??'').replace(/\s+/g,' ').trim();
  const shown=norm(element.innerText||element.textContent);
  // 단추에 보이는 날짜: '1998.03.02', '1998-03-02', '2015.03', '1998년 3월 2일'. 날짜가 아니면(안내 글자) 빈 값.
  const parse=text=>{
    const date=/^(\d{4})\s*(?:년|[.\-/])\s*(\d{1,2})\s*(?:월)?(?:\s*(?:[.\-/])?\s*(\d{1,2})\s*일?)?\.?$/.exec(norm(text));
    return date?date[1]+'-'+date[2].padStart(2,'0')+(date[3]?'-'+date[3].padStart(2,'0'):''):'';
  };
  // 이름: 이 단추를 감싼 가장 가까운 묶음의 이름표. 한 묶음에 단추가 둘 이상이면(기간) 단추의 안내 글자를 덧붙인다.
  let label='',required=false,all=[],owner=null;
  for(let box=element.parentElement?.closest('[role="group"],fieldset'),depth=0;box&&depth<3&&!label;box=box.parentElement?.closest('[role="group"],fieldset'),depth++){
    const caption=box.querySelector(':scope > label,:scope > legend,:scope > * > label');
    if(!caption||caption.contains(element))continue;
    label=norm(caption.innerText||caption.textContent);owner=box;
    required=/\*\s*$/.test(label)||[...caption.attributes].some(attribute=>/required/i.test(attribute.name)&&attribute.value.trim().toLowerCase()!=='false');
    all=[...box.querySelectorAll('[aria-haspopup="grid"]')];
  }
  if(!label)return null;
  // 이력 묶음(카드) 안의 별표 칸은 그 묶음을 쓰고 있을 때만 필수다(관찰기의 다른 칸과 같은 기준: 같은 묶음의 직접 쓰는 글 칸에 값이 있을 때).
  // 쓰지 않는 대학원·프로젝트 묶음의 기간을 필수로 묻지 않는다. 묶음 밖의 칸(생년월일)은 별표대로 필수다.
  if(required){
    const controls='input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([type="file"]),textarea,select,[role="combobox"]';
    for(let card=owner.parentElement?.closest('[role="group"],fieldset'),level=0;card&&level<6;card=card.parentElement?.closest('[role="group"],fieldset'),level++){
      const fields=[...card.querySelectorAll(controls)];
      if(fields.length<3)continue;
      required=fields.some(field=>['INPUT','TEXTAREA'].includes(field.tagName)&&field.getAttribute('role')!=='combobox'&&!field.readOnly&&!!field.value);
      break;
    }
  }
  const plain=label.replace(/\s*\*\s*$/,'');
  // 단추 하나로 받는 기간: 이름이 기간이고 단추가 하나뿐이거나, 단추에 '시작 - 종료'가 보인다.
  const pair=/^(.+?)\s+[-~–]\s+(.+)$/.exec(shown);
  const range=all.length===1&&(/기간|period/i.test(plain)||!!pair&&!!parse(pair[1])&&!!parse(pair[2]));
  if(range){
    const start=parse(pair?pair[1]:shown),end=pair?parse(pair[2]):'';
    const side=part==='end'?'end':'start';
    return {name:(plain+(side==='end'?' 종료일':' 시작일')+(required?' *':'')).slice(0,200),value:side==='end'?end:start,required,
      hint:start||end?'':shown.slice(0,60),endBlocked:side==='end'&&!start,range:true,part:side,rangeStart:start,rangeEnd:end};
  }
  if(part)return null;
  const value=parse(shown);
  // 기간 칸의 안내 글자('입학일')는 값을 넣으면 사라진다. 이름이 넣기 전후로 달라지지 않도록 묶음 안의 순서로 '시작일'·'종료일'을 붙이고,
  // 안내 글자는 설명으로만 내놓는다.
  const order=all.length>1?(all.indexOf(element)<=0?'시작일':'종료일'):'';
  // 기간의 종료일인데 시작일이 아직 비어 있으면 넣지 않아야 한다(종료를 먼저 넣으면 시작일 달력이 막힌다).
  const endBlocked=order==='종료일'&&!/\d{4}/.test(norm(all[0].innerText||all[0].textContent));
  return {name:(plain+(order?' '+order:'')+(required?' *':'')).slice(0,200),value,required,hint:value?'':shown.slice(0,60),endBlocked};
}

/** 관찰 메타를 날짜 칸으로 바꾼다. 달력 단추가 아니면 null. */
export function calendarTriggerMeta(rawMeta,described){
  // 단추로 내놓으면 모델이 넣기 대신 누르기를 고른다. 글 칸(input)으로 내놓아 넣기(fill)로 다루게 한다.
  return described?{...rawMeta,tag:'input',role:'textbox',type:'date',name:described.name,state:described.value,required:described.required,
    description:[rawMeta.description,described.hint].filter(Boolean).join(' '),calendarTrigger:false,calendarDate:true,calendarEndBlocked:described.endBlocked,
    ...(described.range?{calendarRange:true,calendarPart:described.part}:{})}:null;
}

/** 브라우저 안에서 실행: 열린 달력 창을 읽거나(order 없음) 지시한 한 가지를 누른다. */
function calendarPanel(element,order){
  const visible=node=>node.checkVisibility?.()!==false&&node.getClientRects().length>0;
  const roots=[...element.ownerDocument.querySelectorAll('[role="application"],[role="dialog"]')].filter(root=>visible(root)&&
    root.querySelector('[role="grid"],[role="gridcell"]'));
  const root=roots.at(-1);if(!root)return order?false:null;
  const label=node=>node.getAttribute('aria-label')||'';
  const usable=node=>!node.disabled&&node.getAttribute('aria-disabled')!=='true'&&visible(node);
  const labelled=[...root.querySelectorAll('[aria-label]')].filter(visible);
  // 일 단위 달력: 날짜 칸 이름이 'Choose 1990년 1월 8일 월요일'. 연-월 선택판: 달 단추 이름이 '2026년 3월'.
  const days=labelled.map(node=>({node,match:/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/.exec(label(node))})).filter(row=>row.match);
  const months=labelled.map(node=>({node,match:/^(\d{4})년\s*(\d{1,2})월$/.exec(label(node))})).filter(row=>row.match);
  if(!order){
    if(days.length){
      // 앞뒤 달의 날짜가 섞여 있으므로 가운데 칸으로 보이는 달을 정한다.
      const middle=days[Math.floor(days.length/2)].match;
      return {view:'day',year:Number(middle[1]),month:Number(middle[2])};
    }
    if(months.length)return {view:'month',year:Number(months[0].match[1])};
    return {view:null};
  }
  const named=pattern=>[...root.querySelectorAll('button,[role="button"]')].find(node=>usable(node)&&pattern.test(label(node)));
  if(order.move){
    const target=named(order.unit==='year'?(order.move<0?/previous year|이전 연도|이전 해/i:/next year|다음 연도|다음 해/i)
      :(order.move<0?/previous month|이전 달/i:/next month|다음 달/i));
    if(!target)return false;target.click();return true;
  }
  if(order.day){
    const row=days.find(item=>Number(item.match[1])===order.year&&Number(item.match[2])===order.month&&Number(item.match[3])===order.day);
    if(!row||!usable(row.node))return false;row.node.click();return true;
  }
  if(order.month){
    const row=months.find(item=>Number(item.match[1])===order.year&&Number(item.match[2])===order.month);
    if(!row||!usable(row.node))return false;row.node.click();return true;
  }
  return false;
}

/**
 * 달력 단추를 눌러 승인한 날짜(YYYY-MM-DD 또는 YYYY-MM)를 고른다. 단추에 그 날짜가 보일 때만 끝내고, 보이는 값을 돌려준다
 * (일 단위면 YYYY-MM-DD, 연-월 선택판이면 YYYY-MM). 고르지 못하면 달력을 닫고 실패한다. 아무 날짜나 누르지 않는다.
 * part는 기간을 단추 하나로 받는 칸의 쪽('start'·'end')이다.
 */
export async function pickCalendarTriggerDate(page,handle,text,part){
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  const parts=value=>/^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(value??'').trim());
  const matched=parts(text);
  if(!matched)fail('WEB_ACTION_MATERIAL_UNCERTAIN');
  const close=async()=>{await page.keyboard.press('Escape').catch(()=>{});await page.waitForTimeout(150);};
  // 종료일 쪽 칸은 단추를 감싼 요소다. 누르고 달력을 읽는 대상은 그 안의 단추다.
  const button=(await handle.evaluateHandle(element=>element.getAttribute('aria-haspopup')==='grid'?element:element.querySelector('[aria-haspopup="grid"]'))).asElement();
  if(!button)fail('PC_GENERIC_ELEMENT_CHANGED');
  const read=()=>button.evaluate(calendarPanel,null).catch(()=>null);
  const open=async()=>{
    await button.click({timeout:5000});
    let seen=null;
    for(let count=0;count<10&&!(seen=await read())?.view;count++)await page.waitForTimeout(150);
    if(!seen?.view){await close();fail('PC_GENERIC_ELEMENT_CHANGED');}
    return seen;
  };
  // 열린 달력에서 한 날짜를 고른다. 고른 달력의 단위(day·month)를 돌려준다.
  const choose=async wanted=>{
    const year=Number(wanted[1]),month=Number(wanted[2]),day=wanted[3]?Number(wanted[3]):null;
    let seen=await read();
    if(!seen?.view)fail('PC_GENERIC_ELEMENT_CHANGED');
    if(seen.view==='day'){
      // 일 단위 달력인데 승인 값에 일이 없으면 넣지 않는다.
      if(!day)fail('WEB_ACTION_MATERIAL_UNCERTAIN');
      for(let count=0;count<600&&(seen.year!==year||seen.month!==month);count++){
        const behind=seen.year*12+seen.month<year*12+month;
        if(!await button.evaluate(calendarPanel,{move:behind?1:-1,unit:'month'}))fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
        let next=null;
        for(let wait=0;wait<12;wait++){await page.waitForTimeout(50);next=await read();
          if(next?.view==='day'&&(next.year!==seen.year||next.month!==seen.month))break;}
        if(next?.view!=='day'||next.year===seen.year&&next.month===seen.month)fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
        seen=next;
      }
      if(seen.year!==year||seen.month!==month||!await button.evaluate(calendarPanel,{day,year,month}))fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
    }else{
      for(let count=0;count<120&&seen.year!==year;count++){
        if(!await button.evaluate(calendarPanel,{move:seen.year<year?1:-1,unit:'year'}))fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
        let next=null;
        for(let wait=0;wait<12;wait++){await page.waitForTimeout(50);next=await read();if(next?.view==='month'&&next.year!==seen.year)break;}
        if(next?.view!=='month'||next.year===seen.year)fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
        seen=next;
      }
      if(seen.year!==year||!await button.evaluate(calendarPanel,{month,year}))fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
    }
    await page.waitForTimeout(250);
    return seen.view;
  };
  const before=await handle.evaluate(describeCalendarTrigger,part).catch(()=>null);
  let view;
  try{
    if(before?.range&&before.part==='start'){
      // 시작만 들어 있으면 다음에 누르는 날짜가 종료가 된다. 같은 날짜로 기간을 먼저 닫고, 다시 열어 새 시작을 고른다.
      if(before.rangeStart&&!before.rangeEnd){await open();await choose(parts(before.rangeStart));if((await read())?.view)await close();}
      await open();view=await choose(matched);
    }else if(before?.range){
      // 종료는 시작이 있어야 넣는다. 종료까지 들어 있으면 지금 시작을 다시 고른 뒤(새 기간의 시작) 종료를 고른다.
      if(!before.rangeStart)fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
      await open();
      if(before.rangeEnd)await choose(parts(before.rangeStart));
      view=await choose(matched);
    }else{await open();view=await choose(matched);}
  }catch(error){await close();throw error;}
  // 고른 뒤에도 달력이 열려 있으면 닫는다(값은 이미 단추에 들어갔다).
  if((await read())?.view)await close();
  const described=await handle.evaluate(describeCalendarTrigger,part).catch(()=>null);
  await button.dispose().catch(()=>{});
  const wanted=matched[1]+'-'+matched[2]+(view==='day'?'-'+matched[3]:'');
  if(described?.value!==wanted)fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
  return wanted;
}
