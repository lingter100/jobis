import {mrsBasicProjection} from './mrs-basic-fields.mjs';

const require=(ok)=>{if(!ok)throw Error('PC_INPUT_MRS_FIELD_CHANGED');};

/** 현재 공개 설정의 상위 영역과 실제 제목이 함께 맞는 제어만 연결한다. */
export function describeMrsBasicElement(element,spec){
 if(Array.isArray(spec))return spec.map(basic=>({basic,dom:describeMrsBasicElement(element,basic)})).filter(row=>row.dom!==null);
 const root=element.getRootNode();
 let box=null,exactScope=false;
 for(const scope of [...spec.scopes].reverse()){
  const found=[...root.querySelectorAll('[id]')].filter(e=>e.id===String(scope.sn));
  if(found.length>1)throw Error('PC_INPUT_MRS_FIELD_CHANGED');
  if(found.length===1){if(!found[0].contains(element))return null;box=found[0];exactScope=scope.sn===spec.sn;break;}
 }
 if(!box)return null;
 for(const scope of [...spec.scopes].reverse()){
  const found=[...box.querySelectorAll('span[aria-hidden="true"]')].filter(e=>e.textContent.trim()===scope.title&&
   e.nextElementSibling?.querySelector(':scope > p')?.textContent.trim()===scope.title).map(e=>e.parentElement);
  if(found.length>1)throw Error('PC_INPUT_MRS_FIELD_CHANGED');
  if(found.length===1){if(!found[0].contains(element))return null;box=found[0];exactScope=scope.sn===spec.sn;break;}
 }
 const shown=e=>e.isConnected&&e.checkVisibility({visibilityProperty:true})&&!e.disabled;
 if(!shown(element)||element.readOnly)return null;
 // 기간 단축 버튼은 입력칸이 아니다. 승인 날짜를 직접 입력하므로 계산 버튼을 필수값으로 취급하지 않는다.
 if(exactScope&&spec.mode==='date'&&element.tagName==='BUTTON'&&/^\d+\s*(?:개월|년|months?|years?)$/i.test(element.textContent.trim())&&
   [...box.querySelectorAll('input')].filter(e=>e.placeholder===spec.placeholder).length===1)return {auxiliary:true};
 let controls=[];
 if(spec.mode==='radio'){
  controls=[...box.querySelectorAll('input[type="radio"]')].filter(e=>e.name===spec.name);
  if(!controls.includes(element))return null;
  if(controls.length!==spec.options.length||spec.options.some(o=>controls.filter(e=>e.value===o.value).length!==1))throw Error('PC_INPUT_MRS_FIELD_CHANGED');
  const selected=controls.filter(e=>e.checked);if(selected.length>1)throw Error('PC_INPUT_MRS_FIELD_CHANGED');
  return {value:!!element.checked,option:spec.options.find(o=>o.value===element.value),selected:selected[0]?.value??null};
 }
 if(['tab','boolean'].includes(spec.mode)){
  controls=[...box.querySelectorAll('li > button')].filter(e=>spec.options.some(o=>o.label===e.textContent.trim()));
  if(!controls.includes(element))return null;
  if(controls.length!==spec.options.length||spec.options.some(o=>controls.filter(e=>e.textContent.trim()===o.label).length!==1))throw Error('PC_INPUT_MRS_FIELD_CHANGED');
  const selected=controls.filter(e=>e.classList.contains('ats-b1-bold'));if(selected.length>1)throw Error('PC_INPUT_MRS_FIELD_CHANGED');
  const option=spec.options.find(o=>o.label===element.textContent.trim());
  return {value:selected[0]===element,option,selected:selected[0]?spec.options.find(o=>o.label===selected[0].textContent.trim()).value:null};
 }
 if(spec.options){
  controls=[...box.querySelectorAll('button')].filter(e=>!e.closest('li,[id="dropdown-body"]')&&
   (e.textContent.trim()===spec.placeholder||spec.options.some(o=>o.label===e.textContent.trim())));
 }else controls=[...box.querySelectorAll('input,textarea')].filter(e=>spec.mode==='date'?e.placeholder===spec.placeholder:e.name===spec.name);
 if(!controls.includes(element))return null;
 if(controls.length!==1)throw Error('PC_INPUT_MRS_FIELD_CHANGED');
 let value=spec.options?element.textContent.trim()===spec.placeholder?'':element.textContent.trim():element.value;
 if(spec.mode==='date')value=value.replaceAll('.','-');
 // 만원 단위 숫자 칸의 화면 구분자만 제거한다. 임의 기호·소수·잘못된 그룹은 인정하지 않는다.
 if(spec.mode==='number'&&/^[1-9][0-9]{0,2}(?:,[0-9]{3})+$/.test(value))value=value.replaceAll(',','');
 return {value};
}

export async function readMrsBasicTarget(target){
 const state=await target.handle.evaluate(describeMrsBasicElement,target.protocolBinding.basic);
 require(state!==null);return state;
}

export async function fillMrsBasicTarget(target,text,check){
 const spec=target.protocolBinding.basic,expected=mrsBasicProjection(text,spec);
 await check();const state=await readMrsBasicTarget(target);require(state.value==='');
 await target.handle.fill(spec.mode==='date'?expected.replaceAll('-','.'):expected,{timeout:5000});
 if(spec.mode==='date')await target.handle.press('Tab',{timeout:5000});
 require((await readMrsBasicTarget(target)).value===expected);
}

export async function selectMrsBasicTarget(page,target,text,check){
 const spec=target.protocolBinding.basic;require(spec.options?.filter(o=>o.label===text).length===1);
 await check();const state=await readMrsBasicTarget(target);require(state.value==='');
 await target.handle.click({timeout:5000});
 const options=page.locator('[id="dropdown-body"]').getByRole('button',{name:text,exact:true});
 require(await options.count()===1);await check();await options.click({timeout:5000});
 require((await readMrsBasicTarget(target)).value===text);
 return {labelVerified:true,serverCodeVerified:false};
}
