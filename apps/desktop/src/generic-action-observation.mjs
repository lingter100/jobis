/** v3 학습/추론 관찰 규칙. 원문 값·해시·파일경로는 모델 관찰에 넣지 않는다. */
export const MODEL_OBSERVATION_SCHEMA = 'web-action.model-observation.v3';
const materialText=['material_ref','kind','label','question','media_type','purpose','company','position','application_ref'];
const text=(value,limit=1000)=>{
  if(value===null||value===undefined)return null;
  if(typeof value!=='string'||[...value].length>limit)throw new Error('ACTION_METADATA_TEXT_INVALID');
  return value;
};

export function normalizeModelObservation(observation) {
  const target=observation.target??{}, state=observation.execution_state??{};
  const execution={save_status:state.save_status??'unknown',readback_status:state.readback_status??'unknown'};
  if(!['unknown','not_requested','requested','acknowledged'].includes(execution.save_status)||
     !['unknown','not_checked','verified','partial','needs_review'].includes(execution.readback_status))throw new Error('ACTION_EXECUTION_STATE_INVALID');
  return {schema_version:MODEL_OBSERVATION_SCHEMA,goal:text(observation.goal,4000),
    target:Object.fromEntries(['company','posting','position'].map(key=>[key,text(target[key])])),
    materials:observation.materials==null?null:observation.materials.map(item=>({
      ...Object.fromEntries(materialText.map(key=>[key,key==='purpose'?text(item[key])?.toLowerCase()??null:text(item[key])])),characters:item.characters??null,utf16_units:item.utf16_units??null})),
    history:(observation.history??[]).slice(-4).map(value=>text(value,2000)),
    elements:observation.elements.map(source=>{
      const options=(source.options??[]).map(item=>text(typeof item==='object'?item.label:item,300));
      let selected=source.selected_indices??null;
      if(selected===null&&Object.hasOwn(source,'selected'))selected=options.flatMap((label,index)=>source.selected.includes(label)?[index]:[]);
      if(selected!==null&&(!Array.isArray(selected)||selected.some(index=>!Number.isInteger(index)||index<0||index>=options.length)))throw new Error('ACTION_SELECTED_INDEX_INVALID');
      let present=source.value_present??source.valuePresent??null;
      if(present===null&&Object.hasOwn(source,'value'))present=source.value!==null&&source.value!==''&&(!Array.isArray(source.value)||source.value.length>0);
      if(present!==null&&typeof present!=='boolean')throw new Error('ACTION_VALUE_PRESENCE_INVALID');
      const checked=source.checked??null;
      if(checked!==null&&typeof checked!=='boolean')throw new Error('ACTION_CHECKED_INVALID');
      return {ref:text(source.ref,20),tag:text(source.tag,32),role:text(source.role??'',64),name:text(source.name??''),
        type:text(source.type??'',40),context:text(source.context??''),value_present:present,readonly:source.readonly??null,
        required:source.required??null,checked,expanded:source.expanded??null,options,selected_indices:selected,max_length:source.max_length??null};
    }),execution_state:execution};
}

export function actionHistory(receipt,element={}) {
  const action=receipt.action??'unknown';
  const result=receipt.saveRequested||receipt.save_requested?'save_requested':
    receipt.already_matched||receipt.alreadyMatched?'already_matched':
    receipt.verified===true||receipt.status==='verified'?'value_verified':
    ['done','needs_user_input'].includes(action)?'stopped':'unverified';
  return JSON.stringify({action,name:receipt.label??element.name??'',context:receipt.context??element.context??'',result});
}

/** 중앙 wire DTO는 유지한다. 전체 model 직렬화는 AI 경계에서 한 번 수행한다. */
export function modelElements(observation) {
  return observation.elements.map(element=>{
    const result={ref:element.ref,tag:element.tag,role:element.role,name:element.name,context:element.context,
      type:element.type,required:element.required,readonly:element.readonly,valuePresent:element.valuePresent,
      stateSha256:element.stateSha256,options:element.options.map(option=>option.label),selected:element.selected};
    if(element.expanded!==null)result.expanded=element.expanded;
    if(element.checked!==null)result.checked=element.checked;
    const lengths=element.limits.filter(limit=>limit.unit==='UTF16').map(limit=>limit.max);
    if(lengths.length)result.max_length=Math.min(...lengths);
    return result;
  });
}

export function executionState({saveAcknowledged=false,saveRequested=false,readback=null}={}) {
  return {saveStatus:saveAcknowledged?'acknowledged':saveRequested?'requested':'not_requested',
    readbackStatus:readback?.schemaVersion==='generic-readback.v1'&&readback.freshContext===true&&readback.writeRequests===0&&
      ['verified','partial','needs_review'].includes(readback.status)?readback.status:'not_checked'};
}
