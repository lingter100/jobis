import { setTimeout as wait } from 'node:timers/promises';
import { describeGenericElement } from './generic-action-observer.mjs';
import { genericDigest,genericRequire,GENERIC_RISK } from './generic-action-policy.mjs';
import { createComboboxSearchGuard } from './generic-combobox-search-guard.mjs';
import { genericCorporateNameEquals } from './generic-option-alias.mjs';

function popupState(control){
  const root=control.getRootNode(),ids=[...new Set(['aria-controls','aria-owns'].flatMap(name=>(control.getAttribute(name)??'').split(/\s+/).filter(Boolean)))];
  const lists=ids.map(id=>root.getElementById?.(id)).filter(node=>node?.matches('[role="listbox"]'));
  return {linked:lists.length>0,visible:lists.some(node=>node.checkVisibility({visibilityProperty:true,opacityProperty:true})),
    collapsed:control.getAttribute('aria-expanded')==='false'};
}

/** 검색어가 같다는 이유만으로 선택 완료라 하지 않는다. 연결된 유일 선택 옵션의 명시 증거가 필요하다. */
export async function inspectGenericComboboxSelection(target,text){
  const selected=await target.handle.evaluateHandle((control,text)=>{
    if(control.getAttribute('role')!=='combobox'||control.getAttribute('aria-expanded')!=='false'||
      control.getAttribute('aria-valuetext')!==text||'value' in control&&control.value!==text)return null;
    const root=control.getRootNode(),ids=[...new Set(['aria-controls','aria-owns'].flatMap(name=>(control.getAttribute(name)??'').split(/\s+/).filter(Boolean)))];
    const lists=ids.map(id=>[...root.querySelectorAll('[id]')].filter(node=>node.id===id));
    if(lists.length!==1||lists[0].length!==1)return null;
    const list=lists[0][0];
    if(!list.matches('[role="listbox"]')||list.getAttribute('aria-multiselectable')==='true')return null;
    const owners=[...root.querySelectorAll('[role="combobox"]')].filter(node=>
      ['aria-controls','aria-owns'].some(name=>(node.getAttribute(name)??'').split(/\s+/).includes(list.id)));
    if(owners.length!==1||owners[0]!==control)return null;
    const choices=[...list.querySelectorAll('[role="option"][aria-selected="true"]')].filter(node=>node.closest('[role="listbox"]')===list);
    return choices.length===1?choices[0]:null;
  },text);
  try{
    if(!await selected.evaluate(node=>!!node))return null;
    const option=await selected.evaluate(describeGenericElement),control=await target.handle.evaluate(describeGenericElement);
    if(option.disabled||option.name!==text||control.state!==text)return null;
    return {labelVerified:true,stateSha256:genericDigest(control.state),serverCodeVerified:false,evidence:'linked_selected_option'};
  }finally{await selected.dispose();}
}

/** 같은 팝업을 가리키는 명시적인 비제출 버튼만 보조 개방으로 사용한다. */
async function openLinkedPopup(target,check,signal){
  const handles=await target.frame.locator('button,[role="button"]').elementHandles(),matches=[];
  try{
    genericRequire(handles.length<=512,'PC_GENERIC_OPTION_SET_TOO_LARGE');
    for(const handle of handles){
      const linked=await handle.evaluate((button,control)=>{
        if(button===control||button.getRootNode()!==control.getRootNode()||button.closest('[role="listbox"]')||
          (button.form??button.closest('form'))!==(control.form??control.closest('form'))||
          button.matches('a,[href],input')||button.tagName==='BUTTON'&&button.type!=='button')return false;
        const ids=['aria-controls','aria-owns'].flatMap(name=>(control.getAttribute(name)??'').split(/\s+/).filter(Boolean));
        return (button.getAttribute('aria-controls')??'').split(/\s+/).some(id=>ids.includes(id));
      },target.handle);
      if(!linked)continue;
      const meta=await handle.evaluate(describeGenericElement);
      if(meta.visible&&!meta.disabled&&!GENERIC_RISK.test(meta.name)&&/(?:검색|목록\s*(?:열기|보기)|펼치기|\bsearch\b|\bopen\b|\bshow\s+(?:options|suggestions)\b)/i.test(meta.name))matches.push(handle);
    }
    genericRequire(matches.length<2,'PC_GENERIC_OPTION_OPENER_AMBIGUOUS');
    if(!matches.length)return false;
    await check();signal?.throwIfAborted();await matches[0].click({timeout:5000});return true;
  }finally{await Promise.all(handles.map(handle=>handle.dispose().catch(()=>{})));}
}

/** 브라우저 안에서 실행: 이 선택지가 입력 칸이 가리키는 목록(표준 listbox, 또는 가리키는 요소 안의 menu)에 속하는가. */
const linkedOption=(option,control)=>{
  const list=option.closest('[role="listbox"],[role="menu"]');
  if(option.getRootNode()!==control.getRootNode()||list?.getAttribute('aria-multiselectable')==='true')return false;
  const ids=['aria-controls','aria-owns'].flatMap(name=>(control.getAttribute(name)??'').split(/\s+/).filter(Boolean));
  if(list?.matches('[role="listbox"]'))return !!list.id&&ids.includes(list.id);
  // 목록 역할이 없어도 입력 칸이 가리키는 요소 안에 든 선택지는 그 칸의 선택지다
  // (2026-11-14 그리팅: button[aria-controls] → div[role=presentation] > div[role=option]).
  for(let node=option.parentElement;node&&node!==option.ownerDocument.body;node=node.parentElement)if(node.id&&ids.includes(node.id))return true;
  return false;
};
/** 브라우저 안에서 실행: 선택지의 첫 글자 덩어리(부가 설명이 붙은 선택지의 대표 이름). */
const optionPrimary=option=>{const walker=option.ownerDocument.createTreeWalker(option,NodeFilter.SHOW_TEXT);let node;
  while((node=walker.nextNode())){const value=node.textContent.replace(/\s+/g,' ').trim();if(value)return value;}return '';};

/**
 * 선택지가 관찰에 없는 단추형 선택 칸의 목록을 실행 허가 전에 한 번 열어 읽고 닫는다(값은 바꾸지 않는다).
 * 승인 값과 같은 선택지가 없는데 고르기를 실행하면 실패한 동작이 중앙에 남아 이후 입력이 모두 막힌다(2026-11-14 토스 '채용 공고를 접한 경로').
 * 돌려주는 값: [{name,primary,disabled}], 목록을 읽지 못하면 null.
 */
export async function probeGenericComboboxOptions(target,signal){
  if(target.meta.role!=='combobox'||target.meta.tag!=='button'||target.meta.disabled)return null;
  let found=null;
  try{
    await target.handle.click({timeout:5000});
    let prior=null,since=0;
    for(const deadline=Date.now()+2500;Date.now()<deadline;){
      signal?.throwIfAborted();
      const handles=await target.frame.locator('[role="option"]').elementHandles(),rows=[];
      try{
        if(handles.length>512)break;
        for(const handle of handles){
          if(!await handle.evaluate(linkedOption,target.handle))continue;
          const meta=await handle.evaluate(describeGenericElement);
          if(meta.visible)rows.push({name:meta.name,primary:await handle.evaluate(optionPrimary),disabled:!!meta.disabled});
        }
      }finally{await Promise.all(handles.map(handle=>handle.dispose().catch(()=>{})));}
      const fingerprint=genericDigest(rows);
      if(rows.length&&fingerprint===prior&&Date.now()-since>=150){found=rows;break;}
      if(fingerprint!==prior){prior=fingerprint;since=Date.now();}
      await wait(60,undefined,{signal});
    }
  }catch{found=null;}
  // 연 목록은 반드시 닫는다. 닫히지 않으면 다음 관찰에 선택지가 섞인다.
  for(let count=0;count<2&&await target.handle.evaluate(control=>control.getAttribute('aria-expanded')==='true').catch(()=>false);count++){
    await target.handle.press('Escape',{timeout:3000}).catch(()=>{});await wait(150);}
  return found;
}

/** 입력칸은 모델이 고르고, 값은 중앙 승인 자료에서 받는다. 옵션 순서나 회사명을 알지 않는다. */
// 목록에 없는 값을 "지금 적은 검색어 그대로" 넣게 해 주는 선택지(2026-11-14 토스 회사명:
// '찾는 회사가 없으신가요? 현재 검색어로 회사명을 입력하려면 선택해 주세요.'). 누르면 칸에 승인 원문이 그대로 들어간다.
const FREE_ENTRY=/현재\s*검색어(?:로|를)|검색어\s*그대로|직접\s*입력|입력한\s*(?:값|내용|이름)(?:을|으로|를)?\s*(?:그대로\s*)?(?:사용|입력|추가)|use\s+(?:this|the\s+current|what\s+i\s+typed)|enter\s+manually/i;

export async function selectGenericCombobox({target,text,signal,check,reconnect=async()=>target}){
  genericRequire(target.meta.role==='combobox'&&!target.meta.multiple&&typeof text==='string','PC_GENERIC_NOT_SELECTABLE');
  await check();signal?.throwIfAborted();
  if((target.meta.editable||['input','textarea'].includes(target.meta.tag)&&!target.meta.readonly)&&target.meta.state==='')
    await target.handle.fill(text,{timeout:5000});
  else await target.handle.click({timeout:5000});
  await reconnect();
  const existingQuery=target.meta.state!=='';
  const rawValue=await target.handle.evaluate(control=>'value' in control?control.value:null);
  const preserveQuery=async()=>{
    const current=await target.handle.evaluate(describeGenericElement),actualValue=await target.handle.evaluate(control=>'value' in control?control.value:null);
    genericRequire(current.state===text&&actualValue===rawValue,'PC_GENERIC_OPTION_QUERY_CHANGED');
  };
  let seenOptions=[];
  let deadline=Date.now()+5000,everListed=false,retyped=false;let prior=null,since=0,arrowAt=null,openerAt=null,enterTried=false,searchGuard;
  const typedHere=!existingQuery&&(target.meta.editable||['input','textarea'].includes(target.meta.tag))&&!target.meta.readonly;
  try{
  while(true){
    if(Date.now()>=deadline){
      // 검색어를 넣었는데 선택지가 한 번도 뜨지 않았으면 맞는 선택지가 없는 것이 아니라 목록이 아직 뜨지 않은 것이다. 검색어를 한 번 다시 넣고
      // 더 기다린다(2026-11-15 그리팅 학교명·자격증명·시험명: 첫 시도에는 목록이 뜨지 않아 값이 있는데도 사용자에게 물었고, 다시 하면 들어갔다).
      if(everListed||retyped||!typedHere)break;
      retyped=true;await check();signal?.throwIfAborted();
      await target.handle.fill('',{timeout:5000});await wait(200,undefined,{signal});await target.handle.fill(text,{timeout:5000});
      await reconnect();deadline=Date.now()+10000;prior=null;
    }
    await check();signal?.throwIfAborted();
    await searchGuard?.assertReadOnly();
    const popup=await target.handle.evaluate(popupState);
    if(existingQuery&&popup.linked&&popup.collapsed&&!popup.visible){
      if(arrowAt===null){
        // ARIA 표준 목록 열기이다. 같은 원문을 다시 입력하지 않는다.
        await preserveQuery();await target.handle.press('ArrowDown',{timeout:5000});arrowAt=Date.now();await reconnect();await preserveQuery();
      }else if(openerAt===null&&Date.now()-arrowAt>=200){
        openerAt=Date.now();await preserveQuery();
        if(await openLinkedPopup(target,check,signal)){await reconnect();await preserveQuery();}
      }else if(openerAt!==null&&!enterTried&&Date.now()-openerAt>=200&&!target.meta.readonly&&
        (target.meta.editable||['input','textarea'].includes(target.meta.tag))){
        enterTried=true;await preserveQuery();searchGuard=await createComboboxSearchGuard(target);
        try{await target.handle.press('Enter',{timeout:5000,noWaitAfter:true});}
        catch(error){await searchGuard.assertReadOnly();throw error;}
        await searchGuard.assertReadOnly();await reconnect();await preserveQuery();
      }
    }
    const handles=await target.frame.locator('[role="option"]').elementHandles(),related=[];
    try{
      genericRequire(handles.length<=512,'PC_GENERIC_OPTION_SET_TOO_LARGE');
      for(const handle of handles){
        // 표준 목록(listbox)뿐 아니라, 입력 칸이 가리키는 대화상자 안의 메뉴에 선택지를 두는 화면도 같은 목록으로 본다
        // (2026-11-14 토스 회사명: input[aria-owns] → div[role=dialog] > ul[role=menu] > li[role=option]).
        const linked=await handle.evaluate(linkedOption,target.handle);
        if(!linked)continue;const meta=await handle.evaluate(describeGenericElement);
        // 선택지에 부가 설명(사업자번호·주소 등)이 붙으면 전체 글자가 승인 값과 다르다. 첫 글자 덩어리를 대표 이름으로 함께 본다.
        const primary=await handle.evaluate(optionPrimary);
        if(meta.visible)related.push({handle,meta,primary});
      }
      if(related.length)everListed=true;
      const exactMatches=related.filter(item=>!item.meta.disabled&&item.meta.name===text);
      const matches=exactMatches.length?exactMatches:related.filter(item=>!item.meta.disabled&&item.primary===text);
      genericRequire(matches.length<2,'PC_GENERIC_OPTION_AMBIGUOUS');
      const fingerprint=genericDigest(related.map(item=>({name:item.meta.name,disabled:item.meta.disabled})));
      if(matches.length===1&&fingerprint===prior&&Date.now()-since>=120){
        await check();signal?.throwIfAborted();
        await searchGuard?.assertReadOnly();await searchGuard?.close();searchGuard=null;
        const selected=matches[0],latest=await selected.handle.evaluate(describeGenericElement);
        genericRequire(!latest.disabled&&latest.visible&&latest.name===selected.meta.name,'PC_GENERIC_OPTION_CHANGED');
        await selected.handle.click({timeout:5000});
        await reconnect();
        const control=await target.handle.evaluate(describeGenericElement);
        genericRequire(control.state===text,'PC_GENERIC_OPTION_SELECTION_MISMATCH');
        return {labelVerified:true,stateSha256:genericDigest(control.state),serverCodeVerified:false};
      }
      // 같은 글자의 선택지가 없고 검색 결과가 가라앉았을 때(0.9초 동안 같은 목록), 법인 표기만 다른 회사 이름이 하나뿐이면 그것을 고른다.
      // 칸에는 사이트의 표기가 들어가므로 고른 글자(projected)를 돌려주어 기록에 남긴다.
      const corporateMatches=matches.length?[]:related.filter(item=>!item.meta.disabled&&
        (genericCorporateNameEquals(text,item.primary)||genericCorporateNameEquals(text,item.meta.name)));
      if(corporateMatches.length===1&&fingerprint===prior&&Date.now()-since>=900){
        await check();signal?.throwIfAborted();
        await searchGuard?.assertReadOnly();await searchGuard?.close();searchGuard=null;
        const selected=corporateMatches[0],latest=await selected.handle.evaluate(describeGenericElement);
        genericRequire(!latest.disabled&&latest.visible&&latest.name===selected.meta.name,'PC_GENERIC_OPTION_CHANGED');
        await selected.handle.click({timeout:5000});
        await reconnect();
        const control=await target.handle.evaluate(describeGenericElement);
        genericRequire([selected.primary,selected.meta.name].includes(control.state),'PC_GENERIC_OPTION_SELECTION_MISMATCH');
        return {labelVerified:true,stateSha256:genericDigest(control.state),serverCodeVerified:false,projected:control.state};
      }
      // 검색 결과가 가라앉았는데(0.9초 동안 같은 목록) 선택지가 "검색어 그대로 넣기" 하나뿐이면 그것을 누른다.
      // 다른 선택지가 함께 있으면 누르지 않는다(비슷한 이름의 등록된 항목을 건너뛰고 임의로 새로 넣지 않는다).
      const usable=related.filter(item=>!item.meta.disabled);
      if(!matches.length&&usable.length===1&&FREE_ENTRY.test(usable[0].meta.name)&&fingerprint===prior&&Date.now()-since>=900&&
        (target.meta.editable||['input','textarea'].includes(target.meta.tag))&&!target.meta.readonly){
        await check();signal?.throwIfAborted();
        await searchGuard?.assertReadOnly();await searchGuard?.close();searchGuard=null;
        const typed=await target.handle.evaluate(control=>'value' in control?control.value:control.innerText);
        genericRequire(typed===text,'PC_GENERIC_OPTION_QUERY_CHANGED');
        await usable[0].handle.click({timeout:5000});
        await reconnect();
        const control=await target.handle.evaluate(describeGenericElement);
        genericRequire(control.state===text,'PC_GENERIC_OPTION_SELECTION_MISMATCH');
        return {labelVerified:true,stateSha256:genericDigest(control.state),serverCodeVerified:false};
      }
      if(fingerprint!==prior){prior=fingerprint;since=Date.now();}
      // 진단: 고르지 못했을 때 사이트가 보여 준 공개 선택지 이름만 남긴다(승인 자료·입력값 없음).
      seenOptions=related.slice(0,12).map(item=>String(item.meta.name??'').slice(0,60));
    }finally{await Promise.all(handles.map(handle=>handle.dispose().catch(()=>{})));}
    await wait(40,undefined,{signal});
  }
  throw Object.assign(Error('PC_GENERIC_OPTION_REQUIRES_USER'),{seenOptions});
  }finally{await searchGuard?.close();}
}
