import {mrsFieldBox,mrsRowElements,mrsMajorBox,mrsMajorRows,mrsDomValue,mrsComplexProjection,
 applyMrsComplex,readMrsComplex,verifyMrsComplex} from './mrs-complex-fields.mjs';
import {genericRequire} from './generic-action-policy.mjs';

// 현재 공개 설정과 실제 행/입력만 대조한다. 함수 본문은 브라우저 안에서 실행된다.
export const describeMrsComplexElement=new Function('element','catalog',`
 const mrsFieldBox=${mrsFieldBox.toString()},mrsRowElements=${mrsRowElements.toString()},mrsDomValue=${mrsDomValue.toString()};
 const matches=[];
 if(!element.isConnected||element.disabled||element.readOnly)return matches;
 for(const group of catalog){
  const containers=[...element.ownerDocument.querySelectorAll('[id]')].filter(e=>e.id===String(group.sn)&&e.contains(element));
  if(containers.length!==1)continue;
  const rows=mrsRowElements(containers[0],group.title);if(rows.length>20)continue;
  for(const [index,row] of rows.entries()){
   if(!row.contains(element))continue;
   const specs=[...group.fields];
   for(let i=0;i<20;i++)for(const s of group.majorFields)specs.push({...s,majorIndex:i,path:group.majorPath+'.'+i+'.'+s.path});
   for(const spec of specs){
    const box=mrsFieldBox(row,spec);if(!box||!box.contains(element))continue;
    const value=mrsDomValue(box,spec);if(value===null)continue;
    let option=null,match=false;
    if(['text','month','day','number'].includes(spec.mode))match=['INPUT','TEXTAREA'].includes(element.tagName)&&
     (spec.mode==='number'?element.name.endsWith('.'+spec.path):element.placeholder===spec.placeholder);
    if(match&&spec.sameDatePlaceholder){
     const inputs=[...box.querySelectorAll('input')].filter(e=>e.placeholder===spec.placeholder);
     match=inputs.length===2&&inputs[spec.part]===element;
    }
    else if(['school','company','major','catalog'].includes(spec.mode))match=element.tagName==='INPUT'&&element.placeholder===spec.placeholder;
    else if(spec.mode==='tab'){
     const found=spec.options.filter(o=>o.label===element.textContent.trim());
     if(element.matches('li > button')&&found.length===1){match=true;option=found[0];}
    }else if(spec.mode==='dropdown')match=element.tagName==='BUTTON'&&!element.closest('li,[id="dropdown-body"]')&&
      (element.textContent.trim()===spec.placeholder||spec.options.some(o=>o.label===element.textContent.trim()));
    if(!match)continue;
    const name=group.path+'.'+index+'.'+spec.path;
    matches.push({name,complex:spec,rowIdentity:{sn:group.sn,title:group.title,index},rowPath:group.path+'.'+index+'.',
     label:group.scope+' '+(index+1)+' '+group.title+' '+(spec.majorIndex===undefined?'':'전공 '+(spec.majorIndex+1)+' ')+spec.title,
     option,value:option?value===option.label:value});
   }
  }
 }
 return matches;
`);

export const describeMrsRepeatElement=new Function('element','catalog',`
 const mrsRowElements=${mrsRowElements.toString()},mrsMajorBox=${mrsMajorBox.toString()},mrsMajorRows=${mrsMajorRows.toString()};
 for(const g of catalog){
  const containers=[...element.ownerDocument.querySelectorAll('[id]')].filter(e=>e.id===String(g.sn)&&e.contains(element));
  if(containers.length!==1)continue;const box=containers[0],rows=mrsRowElements(box,g.title);
  if(g.inline){
   const adds=[...box.querySelectorAll('button')].filter(b=>b.type==='button'&&b.textContent.trim()==='추가하기');
   if(adds.length===1&&adds[0]===element&&rows.length<20)return {sn:g.sn,title:g.title,scope:g.scope,count:rows.length};
   continue;
  }
  const empty=[...box.querySelectorAll(':scope > button')].filter(b=>b.textContent.trim()===g.title);
  const footer=[...box.children].filter(d=>d.tagName==='DIV'&&!d.querySelector('p[mandatorytype]')&&
   d.querySelector(':scope > div > svg')&&d.querySelector(':scope > div > p')?.textContent.trim()===g.title);
  if(empty.length+footer.length===1&&[...empty,...footer][0]===element&&rows.length<20)
   return {sn:g.sn,title:g.title,scope:g.scope,count:rows.length};
  if(g.majorFields.length)for(const [index,row] of rows.entries()){
   const major=mrsMajorBox(row);if(!major||!major.contains(element))continue;
   const adds=[...major.querySelectorAll('button')].filter(b=>b.type==='button'&&b.textContent.trim()==='추가하기');
   const count=mrsMajorRows(major).length;
   if(adds.length===1&&adds[0]===element&&count<20)
    return {sn:g.sn,title:g.title,scope:g.scope,count,nested:true,index,label:g.title+' '+(index+1)+' 전공'};
  }
 }
 return null;
`);

/** 계약이 확인된 선택·검색 메뉴는 승인 원본을 받는 parent 동작으로만 처리한다. */
export const isMrsDropdownAuxiliary=new Function('element','catalog',`
 const mrsFieldBox=${mrsFieldBox.toString()},mrsRowElements=${mrsRowElements.toString()};
 const menu=element.closest('[id="dropdown-body"]');if(!menu)return false;
 for(const group of catalog){
  const roots=[...element.ownerDocument.querySelectorAll('[id]')].filter(e=>e.id===String(group.sn)&&e.contains(menu));
  if(roots.length!==1)continue;
  for(const row of mrsRowElements(roots[0],group.title)){
   const specs=[...group.fields];
   for(let i=0;i<20;i++)for(const s of group.majorFields)specs.push({...s,majorIndex:i,path:group.majorPath+'.'+i+'.'+s.path});
   for(const spec of specs.filter(s=>['dropdown','school','company','major','catalog'].includes(s.mode))){
    const box=mrsFieldBox(row,spec);if(!box||!box.contains(menu))continue;
    const triggers=spec.mode==='dropdown'?[...box.querySelectorAll('button')].filter(b=>!b.closest('[id="dropdown-body"],li')&&
      (b.textContent.trim()===spec.placeholder||spec.options.some(o=>o.label===b.textContent.trim()))):
      [...box.querySelectorAll('input')].filter(e=>!e.closest('[id="dropdown-body"]')&&e.placeholder===spec.placeholder);
    if(triggers.length===1)return true;
   }
  }
 }
 return false;
`);

export async function genericMrsRepeatHandles(frame,catalog,selector){
 const list=await frame.evaluateHandle(({groups,selector})=>groups.flatMap(g=>{
  const roots=[...document.querySelectorAll('[id]')].filter(e=>e.id===String(g.sn));if(roots.length!==1)return [];
  return [...roots[0].children].filter(d=>d.tagName==='DIV'&&!d.matches(selector)&&!d.querySelector('p[mandatorytype]')&&
    d.querySelector(':scope > div > svg')&&d.querySelector(':scope > div > p')?.textContent.trim()===g.title);
 }),{groups:catalog,selector});
 try{const result=[];for(const h of (await list.getProperties()).values()){if(h.asElement())result.push(h.asElement());else await h.dispose();}return result;}
 finally{await list.dispose();}
}

export async function prepareGenericMrsRepeat(page,t){
 const b=t.protocolBinding.repeat;
 const root=await page.locator(`[id="${b.sn}"]`).elementHandle();genericRequire(root,'PC_GENERIC_MRS_ROW_CHANGED');
 const parentRows=await root.evaluateHandle(mrsRowElements,b.title);
 let row,major,prior;
 try{
  if(b.nested){
   row=(await parentRows.evaluateHandle((rows,index)=>rows[index]??null,b.index)).asElement();genericRequire(row,'PC_GENERIC_MRS_ROW_CHANGED');
   major=(await row.evaluateHandle(mrsMajorBox)).asElement();genericRequire(major,'PC_GENERIC_MRS_ROW_CHANGED');
   prior=await major.evaluateHandle(mrsMajorRows);
  }else prior=await root.evaluateHandle(mrsRowElements,b.title);
  genericRequire(await prior.evaluate(rows=>rows.length)===b.count&&await (major??root).evaluate((e,h)=>e.contains(h),t.handle),'PC_GENERIC_MRS_ROW_CHANGED');
 }catch(error){await prior?.dispose();await major?.dispose();await row?.dispose();await parentRows.dispose();await root.dispose();throw error;}
 return {async verify(){
  if(b.nested){
   const parents=await root.evaluateHandle(mrsRowElements,b.title);
   try{genericRequire(await parents.evaluate((rows,prior)=>rows.length===prior.length&&prior.every((r,i)=>r.isConnected&&rows[i]===r),parentRows),'PC_GENERIC_MRS_ROW_CHANGED');}
   finally{await parents.dispose();}
  }
  const current=b.nested?await major.evaluateHandle(mrsMajorRows):await root.evaluateHandle(mrsRowElements,b.title);
  try{genericRequire(await current.evaluate((rows,prior)=>rows.length===prior.length+1&&prior.every((row,i)=>row.isConnected&&rows[i]===row),prior),'PC_GENERIC_MRS_ROW_CHANGED');}
  finally{await current.dispose();}
 },async close(){await prior.dispose();await major?.dispose();await row?.dispose();await parentRows.dispose();await root.dispose();}};
}

/** 검색으로 input이 사라져도 같은 행의 같은 논리 칸만 다시 읽는다. 입력은 재실행하지 않는다. */
async function withTarget(page,t,fn){
 const b=t.protocolBinding,{sn,title,index}=b.rowIdentity;
 const container=await page.locator(`[id="${sn}"]`).elementHandle();
 genericRequire(container,'PC_GENERIC_MRS_FIELD_CHANGED');let list,row,handle;
 try{
  list=await container.evaluateHandle(mrsRowElements,title);
  row=(await list.evaluateHandle((rows,index)=>rows[index]??null,index)).asElement();
  genericRequire(row,'PC_GENERIC_MRS_FIELD_CHANGED');
  handle=(await row.evaluateHandle(mrsFieldBox,b.complex)).asElement();
  genericRequire(handle,'PC_GENERIC_MRS_FIELD_CHANGED');
  if(t.coverageScope)genericRequire(await handle.evaluate((box,{map,key})=>{
   for(let e=box;e;e=e.parentElement)if(map.get(e)?.key===key)return true;return false;
  },t.coverageScope),'PC_GENERIC_MRS_ROW_CHANGED');
  const legacy={handle,row,mrsComplex:b.complex,mrsRowPath:b.rowPath,mrsRowIdentity:b.rowIdentity};
  await verifyMrsComplex(legacy);return await fn(legacy);
 }finally{await handle?.dispose();await row?.dispose();await list?.dispose();await container.dispose();}
}

export async function readGenericMrsComplex(page,t){
 return withTarget(page,t,async legacy=>{
  const {value}=await readMrsComplex(legacy),option=t.protocolBinding.option;
  return option?value===option.label:value;
 });
}
export async function genericMrsComplexOwner(page,t){
 return withTarget(page,t,legacy=>legacy.row.evaluateHandle(e=>e));
}
/** 선택 칩으로 바뀐 동일 셀을 읽기만 한다. 다른 행/복제 셀은 이전 입력으로 인정하지 않는다. */
export async function readRetainedMrsComplex(page,handle,binding){
 return withTarget(page,{protocolBinding:binding},async legacy=>{
  genericRequire(await legacy.handle.evaluate((box,prior)=>box===prior&&box.isConnected,handle),'PC_GENERIC_RESUME_PROTOCOL_CHANGED');
  return (await readMrsComplex(legacy)).value;
 });
}
export async function applyGenericMrsComplex(page,t,text,check){
 return withTarget(page,t,async legacy=>{
  genericRequire(await legacy.handle.evaluate((box,input)=>input.isConnected&&box.contains(input),t.handle),'PC_GENERIC_MRS_FIELD_CHANGED');
  await applyMrsComplex(page,legacy,mrsComplexProjection(text,t.protocolBinding.complex),check);
  return {labelVerified:true,serverCodeVerified:false};
 });
}
export async function reconnectGenericMrsComplex(page,t){
 return withTarget(page,t,async legacy=>{
  // 전공/학교 검색 input만 선택 칩으로 바뀌는 경우. 행 전체 교체/이동은 거절한다.
  if(await t.handle.evaluate(e=>e.isConnected))return;
  genericRequire(['school','company','major','catalog'].includes(t.protocolBinding.complex.mode),'PC_GENERIC_MRS_FIELD_CHANGED');
  const value=(await readMrsComplex(legacy)).value;genericRequire(value!=='','PC_GENERIC_MRS_FIELD_CHANGED');
  const replacement=(await legacy.handle.evaluateHandle(e=>e)).asElement(),old=t.handle;
  t.handle=replacement;t.reconnectedAfterRender=true;await old.dispose();
 });
}
