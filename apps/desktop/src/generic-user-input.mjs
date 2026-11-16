import { fillDateSegments,describeDateSegments,normalizeDateText } from './generic-date-segments.mjs';
import { pickCalendarTriggerDate } from './generic-calendar-trigger.mjs';
import { pickAddressFromSearch } from './generic-address-search.mjs';
import { selectGenericCombobox } from './generic-combobox.mjs';

/**
 * 자료가 불확실해 건너뛴 칸을 사용자가 다람쥐 말풍선에서 채우는 흐름(2026-11-13 사용자 결정).
 * 목록에는 사이트 칸 이름과 사이트 선택지만 담는다. 승인 자료 원문·개인정보는 담지 않는다.
 */
export function genericNeedsInputItems(snapshot,coverage){
  // 규약이 따로 찾은 선택 항목(예: 윈스 URL 종류)은 칸 목록에 없으므로 뒤에 붙인다.
  return [...genericFieldNeeds(snapshot,coverage),...(snapshot.protocolNeeds??[])];
}
function genericFieldNeeds(snapshot,coverage){
  const current=coverage.currentFields(snapshot).filter(field=>!coverage.identityAmbiguous(snapshot,field.elementRef));
  // 라디오 묶음은 선택지마다 따로 묻지 않고 묶음 하나를 선택형 질문으로 묻는다(2026-11-15: 선택지 이름이 글 칸처럼 하나씩 나옴).
  // 규약에 묶인 라디오(윈스)는 규약의 선택 흐름이 맡으므로 그대로 둔다.
  const membersOf=target=>target?.meta?.choiceGroup&&!target.protocolBinding?current.filter(other=>{const peer=snapshot.targets.get(other.elementRef);
    return peer&&!peer.protocolBinding&&peer.frame===target.frame&&peer.meta.choiceGroup===target.meta.choiceGroup;}):[];
  const asked=new Set();
  return current.filter(field=>field.status==='ambiguous'||field.status==='unavailable'&&field.required).flatMap(field=>{
    const target=snapshot.targets.get(field.elementRef),meta=target?.meta??{};
    const members=membersOf(target);
    if(members.length){
      const first=members[0];if(asked.has(first.fieldKey))return [];asked.add(first.fieldKey);
      const peers=members.map(member=>snapshot.targets.get(member.elementRef));
      // 이미 하나를 고른 묶음은 묻지 않는다.
      if(peers.some(peer=>peer.meta.state===true))return [];
      const names=peers.filter(peer=>!peer.meta.disabled).map(peer=>String(peer.meta.name??'').replace(/\s+/g,' ').trim()).filter(Boolean);
      const label=String(meta.context??'').replace(/\s+/g,' ').trim()||field.label;
      return [{fieldKey:first.fieldKey,label,required:members.some(member=>member.required),kind:'select',
        options:names.filter((name,index)=>names.indexOf(name)===index&&names.lastIndexOf(name)===index).slice(0,60),
        choiceRefs:members.map(member=>member.elementRef),...genericNeedDetail({...field,label},{...meta,context:''},target)}];
    }
    // 체크 칸은 글로 답할 수 없다. '예/아니오' 선택으로 묻는다(2026-11-15: 체크 칸이 글 상자로 나와 무엇을 적어도 넣지 못함).
    if(field.kind!=='file'&&(meta.type==='checkbox'||meta.role==='checkbox'||meta.role==='switch'))
      return [{fieldKey:field.fieldKey,label:field.label,required:!!field.required,kind:'select',options:['예','아니오'],check:true,
        ...genericNeedDetail(field,meta,target)}];
    const choice=meta.tag==='select'||meta.role==='combobox';
    const options=choice?(meta.options?.length?meta.options.filter(option=>!option.disabled).map(option=>option.label):
      (target?.protocolBinding?.basic?.options??target?.protocolBinding?.complex?.options??[]).map(option=>option.label)):[];
    // 눌러야 선택지가 생기는 버튼형 목록은 미리 열어 읽어 둔 선택지를 쓴다(discoverGenericChoiceOptions).
    if(choice&&!options.length)options.push(...(discovered.get(coverage)?.get(field.fieldKey)??[]));
    return [{fieldKey:field.fieldKey,label:field.label,required:!!field.required,kind:field.kind==='file'?'file':choice?'select':'text',
      options:options.filter(label=>typeof label==='string'&&label&&label!=='선택안함').slice(0,60),
      // 날짜 칸은 말풍선에서 달력으로 고르게 한다(연-월만 받는 칸은 달 고르기). 손으로 적은 여러 표기도 받는다.
      ...(!choice&&field.kind!=='file'&&['date','month'].includes(meta.type)?{inputType:meta.type}:{}),
      ...genericNeedDetail(field,meta,target)}];
  });
}

/**
 * 말풍선이 무엇을 묻는지 알 수 있게 칸 주변 정보를 덧붙인다(2026-11-14 사용자 지적: 칸 이름 하나만 보여 줘 무엇을 넣으라는지 알 수 없다).
 * 사이트 화면에 보이는 글자와 칸 제약만 담는다. 저장 자료의 원문은 담지 않는다.
 * - context: 칸이 속한 묶음 이름(예: '포트폴리오', '학력 1 대학교'). 칸 이름에 이미 들어 있으면 뺀다.
 * - hint: 칸 설명·입력 형식·글자 수 제한.
 * - reason: 'ambiguous'(저장 자료 중 어느 것인지 못 정함) | 'missing'(저장 자료에 없음).
 */
export function genericNeedDetail(field,meta,target){
  const clean=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
  const label=clean(field.label),context=clean(meta.context).slice(0,80),hints=[];
  const description=clean(meta.description);
  if(description&&description!==label&&!label.includes(description))hints.push(description.slice(0,120));
  if(meta.type==='date')hints.push('날짜 형식: 2024-03-02');
  else if(meta.type==='month')hints.push('연·월 형식: 2024-03');
  else if(meta.type==='number'||target?.protocolBinding?.complex?.mode==='number')hints.push('숫자만');
  else if(meta.type==='url')hints.push('https://로 시작하는 주소');
  else if(meta.type==='email')hints.push('이메일 주소');
  else if(meta.type==='tel')hints.push('전화번호');
  const question=target?.protocolBinding?.question;
  const max=Number.isInteger(question?.maxLength)&&question.maxLength>0?question.maxLength:(meta.limits??[]).find(limit=>limit.unit==='UTF16')?.max;
  const min=[question?.minLength,meta.minLength].find(value=>Number.isInteger(value)&&value>0)??null;
  if(min&&max)hints.push(`${min}~${max}자`);else if(max)hints.push(`최대 ${max}자`);else if(min)hints.push(`최소 ${min}자`);
  return {...(context&&!label.includes(context)?{context}:{}),...(hints.length?{hint:hints.join(' · ').slice(0,200)}:{}),
    reason:field.status==='ambiguous'?'ambiguous':'missing'};
}

// 작업(coverage)마다 칸별로 한 번 읽어 둔 선택지. 사이트 화면의 글자만 담는다.
const discovered=new WeakMap();

/**
 * 확인이 필요한 버튼형 선택 칸(role=combobox인 버튼) 가운데 선택지를 아직 모르는 칸을 한 번 열어 선택지 글자를 읽고 닫는다.
 * 고르지는 않는다. 말풍선이 글 상자 대신 선택 목록을 보여 주게 하려는 것이다(2026-11-14 토스 '채용 공고를 접한 경로').
 * 화면을 건드리므로, 돌려주는 값(연 칸 수)이 0보다 크면 부르는 쪽이 화면을 다시 읽어야 한다. 칸마다 한 번만 연다.
 */
export async function discoverGenericChoiceOptions({page,snapshot,coverage,signal}){
  let known=discovered.get(coverage);if(!known)discovered.set(coverage,known=new Map());
  let opened=0;
  for(const item of genericFieldNeeds(snapshot,coverage)){
    if(item.kind!=='select'||item.options.length||known.has(item.fieldKey))continue;
    const field=coverage.currentFields(snapshot).find(row=>row.fieldKey===item.fieldKey);
    const target=field&&snapshot.targets.get(field.elementRef);
    // 검색형 선택 칸(input role=combobox)도 눌러서 목록을 읽는다. 글 상자로 물으면 목록에 없는 글자를 받아 넣지 못한다(2026-11-16 그리팅 동국제강 '1순위 희망 직무').
    if(!target||target.protocolBinding||target.meta.role!=='combobox'||!['button','div','span','input'].includes(target.meta.tag)||target.meta.disabled)continue;
    signal?.throwIfAborted();
    known.set(item.fieldKey,[]);opened++;
    const read=()=>target.handle.evaluate(control=>{
      const norm=value=>String(value??'').replace(/\s+/g,' ').trim();
      const visible=element=>element.checkVisibility?.({visibilityProperty:true,opacityProperty:true});
      const ids=['aria-controls','aria-owns'].flatMap(name=>(control.getAttribute(name)??'').split(/\s+/)).filter(Boolean);
      const lists=ids.map(id=>document.getElementById(id)).filter(Boolean);
      const nodes=lists.length?lists.flatMap(list=>[...list.querySelectorAll('[role="option"]')]):[...document.querySelectorAll('[role="option"]')];
      return nodes.filter(node=>visible(node)&&node.getAttribute('aria-disabled')!=='true').map(node=>norm(node.innerText)).filter(Boolean);
    }).catch(()=>[]);
    try{
      await target.handle.click({timeout:5000});
      let labels=[];
      for(const until=Date.now()+2500;!(labels=await read()).length&&Date.now()<until;)await page.waitForTimeout(150);
      // 같은 글자가 둘 이상이면 어느 것을 고를지 정할 수 없으므로 목록에서 뺀다.
      known.set(item.fieldKey,labels.filter((label,index)=>label.length<=120&&labels.indexOf(label)===index&&labels.lastIndexOf(label)===index).slice(0,60));
    }catch{/* 열지 못하면 글 상자로 묻는다. */}
    for(let attempt=0;attempt<2;attempt++){
      if(await target.handle.evaluate(control=>control.getAttribute('aria-expanded')!=='true').catch(()=>true))break;
      await page.keyboard.press('Escape').catch(()=>{});await page.waitForTimeout(200);
    }
  }
  return opened;
}

/** 칸에 보이는 글자. 버튼형 선택 칸은 표시 글자, 입력 칸은 값을 읽는다. */
const shownText=target=>target.handle.evaluate(element=>('value' in element&&element.tagName!=='BUTTON'?element.value:element.innerText||element.textContent||'').trim()).catch(()=>'');

/**
 * 보이는 선택지 중 글자가 text와 같은 것 하나에 표식을 단다. 칸 자신·칸 안의 글자는 제외하고,
 * 같은 글자를 감싼 부모·자식이 함께 잡히면 가장 안쪽만 남긴다. 목록 항목(role=option·li)을 우선한다.
 * 돌려주는 값: 표식을 단 개수(1이어야 누른다).
 */
const markChoice=(target,text)=>target.handle.evaluate((control,wanted)=>{
  for(const old of document.querySelectorAll('[data-jobis-pick]'))old.removeAttribute('data-jobis-pick');
  const norm=value=>String(value??'').replace(/\s+/g,' ').trim();
  let found=[...document.querySelectorAll('body *')].filter(element=>element!==control&&!control.contains(element)&&
    norm(element.innerText)===wanted&&element.checkVisibility?.({visibilityProperty:true,opacityProperty:true}));
  found=found.filter(element=>!found.some(other=>other!==element&&element.contains(other)));
  const listed=found.filter(element=>element.closest('[role="option"],[role="listbox"],li,[role="menuitem"]'));
  const pick=listed.length?listed:found;
  if(pick.length===1)pick[0].setAttribute('data-jobis-pick','1');
  return pick.length;
},text).catch(()=>0);

/**
 * 버튼형 맞춤 목록(윈스 '관계'·'지원분야' 등): 같은 글자의 보이는 선택지 하나를 누른다. 하나로 정해지지 않으면 넣지 않는다.
 * 목록이 이미 열려 있으면 칸을 다시 누르지 않는다(다시 누르면 열린 목록이 닫힌다, 2026-11-13 윈스 지원분야).
 */
async function pickByText(page,target,text){
  let count=await markChoice(target,text);
  if(count!==1){
    await target.handle.click({timeout:5000});
    for(const until=Date.now()+2500;(count=await markChoice(target,text))!==1&&Date.now()<until;)await page.waitForTimeout(150);
  }
  if(count!==1){await page.keyboard.press('Escape').catch(()=>{});return false;}
  const picked=page.locator('[data-jobis-pick]').first();
  try{await picked.click({timeout:5000});}finally{await picked.evaluate(element=>element.removeAttribute('data-jobis-pick')).catch(()=>{});}
  await page.waitForTimeout(250);return true;
}

/**
 * 사용자가 준 값을 해당 칸에 넣는다. 사람이 직접 입력한 것과 같게 다루며 승인 영수증을 만들지 않는다.
 * 넣은 뒤 칸에 그 값이 보일 때만 '사용자 입력'으로 표시한다. 넣지 못하면 확인 필요로 남겨 말풍선에 다시 보인다.
 * 돌려주는 값: 넣은 칸 수.
 */
export async function applyGenericUserInputs({page,snapshot,coverage,inputs,signal,protocol}){
  const items=new Map(genericNeedsInputItems(snapshot,coverage).map(item=>[item.fieldKey,item]));
  let applied=0;
  for(const input of inputs){
    signal?.throwIfAborted();
    const item=items.get(input.fieldKey);if(!item||item.kind==='file'||typeof input.text!=='string'||!input.text.trim())continue;
    if((snapshot.protocolNeeds??[]).includes(item)){
      if(item.options.includes(input.text.trim())&&await protocol?.applyChoice?.(item.fieldKey,input.text.trim()).catch(()=>false))applied++;
      continue;
    }
    const field=coverage.currentFields(snapshot).find(row=>row.fieldKey===input.fieldKey);
    const target=field&&snapshot.targets.get(field.elementRef);if(!target)continue;
    const text=input.text.trim();
    if(item.choiceRefs){
      // 라디오 묶음: 이름이 답과 같은 선택지 하나를 누르고, 골라진 것을 확인한 뒤 묶음 전체를 '사용자 입력'으로 표시한다.
      const picks=item.choiceRefs.map(ref=>snapshot.targets.get(ref)).filter(peer=>peer&&!peer.meta.disabled&&String(peer.meta.name??'').replace(/\s+/g,' ').trim()===text);
      if(picks.length!==1)continue;
      const checked=()=>picks[0].handle.evaluate(element=>element.checked===true||element.getAttribute('aria-checked')==='true').catch(()=>false);
      await picks[0].handle.click({timeout:5000}).catch(()=>{});
      // 모양만 입힌 이름표가 라디오를 덮고 있으면 화면 클릭이 닿지 않는다. 그때는 요소의 클릭을 직접 부른다.
      if(!await checked())await picks[0].handle.evaluate(element=>element.click()).catch(()=>{});
      await page.waitForTimeout(200);
      if(!await checked())continue;
      for(const ref of item.choiceRefs)coverage.markUserFilled(snapshot,ref);
      applied++;await protocol?.recordUserInput?.(picks[0]);continue;
    }
    if(item.check){
      // 체크 칸: '예'면 체크하고 '아니오'면 체크를 푼다. 화면 상태가 답과 같을 때만 '사용자 입력'으로 표시한다.
      if(!['예','아니오'].includes(text))continue;
      const wanted=text==='예';
      const checked=()=>target.handle.evaluate(element=>element.checked===true||element.getAttribute('aria-checked')==='true').catch(()=>null);
      if(await checked()!==wanted){
        await target.handle.click({timeout:5000}).catch(()=>{});
        if(await checked()!==wanted)await target.handle.evaluate(element=>element.click()).catch(()=>{});
        await page.waitForTimeout(200);
      }
      if(await checked()!==wanted)continue;
      coverage.markUserFilled(snapshot,field.elementRef);applied++;await protocol?.recordUserInput?.(target);continue;
    }
    try{
      if(item.kind==='select'){
        if(item.options.length&&!item.options.includes(text))continue;
        if(target.meta.tag==='select')await target.handle.selectOption({label:text},{timeout:5000});
        else{
          let done=false;
          // 규약에 묶인 드롭다운(윈스 계열·소재지 등)은 실행기가 승인 값을 넣을 때 쓰는 규약의 선택 방식을 먼저 쓴다.
          // 화면 글자만으로 고르는 방식은 목록이 늦게 뜨거나 같은 글자가 여럿이면 실패했다(2026-11-14 윈스 고등학교 계열).
          if(target.protocolBinding&&target.protocolBinding.basic?.mode!=='address'&&protocol?.select)
            try{await protocol.select(target,text,async()=>{signal?.throwIfAborted();});done=true;}catch{await page.keyboard.press('Escape').catch(()=>{});}
          if(!done&&target.meta.role==='combobox')
            try{await selectGenericCombobox({target,text,signal,check:async()=>{}});done=true;}catch{/* 맞춤 목록이면 아래 방식으로 다시 시도한다. */}
          if(!done&&!await pickByText(page,target,text))continue;
        }
      }else if(target.meta.dateSegments){
        // 날짜 조각 칸: 사용자가 준 날짜를 조각별로 넣는다. 넣은 값이 같을 때만 끝난다.
        await fillDateSegments(page,target.handle,text);
        coverage.markUserFilled(snapshot,field.elementRef);applied++;await protocol?.recordUserInput?.(target);continue;
      }else if(target.meta.addressSearch){
        // '주소 찾기' 주소 칸: 사용자가 준 주소로 검색해 같은 결과 하나를 고른다.
        await pickAddressFromSearch(page,target.handle,text);
        coverage.markUserFilled(snapshot,field.elementRef);applied++;await protocol?.recordUserInput?.(target);continue;
      }else if(target.meta.calendarDate){
        // 달력 단추 날짜 칸: 사용자가 준 날짜를 달력에서 고른다. 단추에 그 날짜가 보일 때만 끝난다.
        await pickCalendarTriggerDate(page,target.handle,normalizeDateText(text)??text,target.meta.calendarPart);
        coverage.markUserFilled(snapshot,field.elementRef);applied++;await protocol?.recordUserInput?.(target);continue;
      }else await target.handle.fill(text,{timeout:5000});
    }catch{continue;}
    const shown=target.meta.tag==='select'?await target.handle.evaluate(element=>element.selectedOptions?.[0]?.label??'').catch(()=>''):await shownText(target);
    if(shown!==text&&!shown.includes(text))continue;
    coverage.markUserFilled(snapshot,field.elementRef);applied++;
    await protocol?.recordUserInput?.(target);
  }
  return applied;
}
