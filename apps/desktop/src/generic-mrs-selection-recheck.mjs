import {genericDigest,genericPlanDigest,genericRequire} from './generic-action-policy.mjs';
import {mrsComplexCatalog,mrsMajorFields,mrsRowElements,mrsFieldBox,mrsDomValue,mrsMajorBox,mrsMajorRows} from './mrs-complex-fields.mjs';
import {mrsRejectedValueCode} from './generic-mrs-repeat-policy.mjs';

const fail=ok=>genericRequire(ok,'PC_GENERIC_RESUME_SELECTION_UNCONFIRMED');
const retainedRowIndex=new Function('root','args',`const rows=(${mrsRowElements.toString()})(root,args.title);return rows.indexOf(args.owner);`);
const invalidValue=receipt=>receipt.action==='fill'&&['PC_INPUT_NUMBER_INVALID','PC_INPUT_DATE_INVALID','PC_INPUT_DATE_PRECISION_REQUIRED'].includes(receipt.errorCode);
const majorCount=new Function('row',`return (${mrsMajorRows.toString()})((${mrsMajorBox.toString()})(row)).length;`);
export const eligibleMrsSelection=receipt=>receipt?.status==='needs_review'&&['fill','select'].includes(receipt.action)&&
 (invalidValue(receipt)||receipt.errorCode==='PC_EXACT_FILL_MISMATCH'||receipt.action==='fill'&&receipt.errorCode==='PC_INPUT_SEARCH_REQUIRES_REVIEW'||receipt.action==='select'&&['PC_GENERIC_ACTION_UNCONFIRMED','PC_INPUT_OPTION_REQUIRES_REVIEW'].includes(receipt.errorCode))&&receipt.writeAttempted===true&&receipt.submissionAuthorized===false&&
 receipt.materialRef?.startsWith('profile:')&&receipt.sourceScopeKey&&!receipt.network&&!receipt.networkFailure&&
 !receipt.saveRequested&&!receipt.stepSaveRequested&&!receipt.fileMaterials;

/** 미적용 실패 뒤 같은 원본의 새 입력이 확인됐다면 과거 실패는 역사로 보존한다.
 * 새 입력의 실제 DOM 대조는 paused-session의 일반 기대값 검사가 계속 수행한다. */
export function resolvedMrsSelectionRecheck(row,receipt){
 const j=row.journal,proof=j.effectRechecks?.find(p=>p.receipt.operationId===receipt.operationId),
  expected=j.readbackExpectations?.find(e=>e.operationId===receipt.operationId);
 if(!proof||genericPlanDigest(proof.receipt)!==genericPlanDigest(receipt)||!expected?.notApplied||
  expected.materialRef!==receipt.materialRef||expected.sourceSha256!==receipt.sourceSha256||
  !j.acceptedEffectRechecks?.includes(genericPlanDigest(proof)))return null;
 const state=j.protocol?.target?.pageUrl===expected.pageUrl?j.protocol:j.protocolSteps?.[expected.pageUrl]??j.protocol;
 const field=state?.fields?.[expected.protocol?.binding?.name],next=row.receipts.find(r=>r.operationId===field?.operationId),
  nextExpected=j.readbackExpectations?.find(e=>e.operationId===next?.operationId);
 if(!next?.verified||!j.acknowledgedOperations?.includes(next.operationId)||row.receipts.indexOf(next)<=row.receipts.indexOf(receipt)||
  next.materialRef!==receipt.materialRef||next.sourceSha256!==receipt.sourceSha256||nextExpected?.notApplied||
  nextExpected?.materialRef!==next.materialRef||nextExpected.sourceSha256!==next.sourceSha256||
  !nextExpected?.protocol||genericPlanDigest(nextExpected.protocol.binding)!==genericPlanDigest(expected.protocol.binding)||
  genericPlanDigest(field.binding)!==genericPlanDigest(expected.protocol.binding))return null;
 return proof;
}

/** 저장 전 현재 값 대조에는 새 성공 입력을 사용한다. 과거 미적용 원본은 원장에서 지우지 않는다. */
export function currentMrsCompletionExpectations(journal,receipts){
 const row={journal,receipts};
 return (journal.readbackExpectations??[]).filter(expected=>{
  if(!expected.notApplied)return true;
  const receipt=receipts.find(item=>item.operationId===expected.operationId);
  return !receipt||!resolvedMrsSelectionRecheck(row,receipt);
 });
}

/** 새 연결에서는 실제 적용한 값만 조회한다. 미적용 실패는 별도 재개 근거와 원본 영수증으로 남는다. */
export function appliedMrsReadbackExpectations(journal,receipts){
 return (journal.readbackExpectations??[]).filter(expected=>{
  if(!expected.notApplied)return true;
  const receipt=receipts.find(r=>r.operationId===expected.operationId),proof=journal.effectRechecks?.find(p=>p.receipt.operationId===expected.operationId);
  return !receipt||!proof||!journal.acceptedEffectRechecks?.includes(genericPlanDigest(proof))||
   !['same_live_rejected_option','same_live_rejected_value','same_live_untransferred_file'].includes(proof.verification)||
   genericPlanDigest(proof.receipt)!==genericPlanDigest(receipt)||proof.stateSha256!==expected.stateSha256||
   proof.sourceSha256!==expected.sourceSha256||receipt.materialRef!==expected.materialRef||
   proof.fieldBindingSha256!==genericPlanDigest(expected.protocol?.binding);
 });
}

/** 선택 클릭은 반복하지 않는다. 당시 관찰·같은 행·현재 선택 칩·원본이 모두 같은 경우만 별도 근거를 남긴다. */
export async function recheckMrsSelectionEffect({row,receipt,observation,assertOwner}){
 fail(eligibleMrsSelection(receipt));await assertOwner();
 const page=row.session.page,state=row.journal.protocol,original=observation?.request,material=row.knownMaterials.get(receipt.materialRef);
 const searchRejected=receipt.errorCode==='PC_INPUT_SEARCH_REQUIRES_REVIEW';
 const valueRejected=invalidValue(receipt),rejected=valueRejected||searchRejected||receipt.errorCode==='PC_INPUT_OPTION_REQUIRES_REVIEW';
 fail(state?.adapter==='mrs-step.v1'&&row.protocol?.state===state&&page.url()===state.target.pageUrl&&
  new URL(page.url()).origin==='https://wins21.recruiter.co.kr'&&original?.siteSessionId===row.journal.siteSessionId&&
  original.pageRevision===receipt.pageRevision&&observation.ownerId===row.device.ownerId&&observation.jobId===row.job.id&&
  material?.approved&&material.kind==='profile'&&material.sha256===receipt.sourceSha256&&typeof material.text==='string');
 const elements=original.elements.filter(e=>e.ref===receipt.elementRef&&(valueRejected?e.tag==='input':e.role==='combobox')&&e.valuePresent===false);fail(elements.length===1);
 const element=elements[0],fields=row.coverage.state.fields.filter(f=>f.scopeKey===receipt.sourceScopeKey&&f.label===element.name&&
  !f.identityAmbiguous&&f.firstSeen<=original.sequence);fail(fields.length===1);const field=fields[0];
 const owner=await row.coverage.retainedScope(page,receipt.sourceScopeKey);fail(owner);let cell;
 try{
  const matches=[];
  for(const group of mrsComplexCatalog(state.before.config)){
   const roots=await page.locator(`[id="${group.sn}"]`).elementHandles();
   try{if(roots.length!==1)continue;const index=await roots[0].evaluate(retainedRowIndex,{owner,title:group.title});if(index<0)continue;
   const specs=[...group.fields,...Array.from({length:20},(_,i)=>mrsMajorFields(group,i)).flat()];
   for(const spec of specs.filter(s=>(valueRejected?['number','month','day']:['school','company','major','catalog','dropdown']).includes(s.mode))){
    const label=group.scope+' '+(index+1)+' '+group.title+' '+(spec.majorIndex===undefined?'':'전공 '+(spec.majorIndex+1)+' ')+spec.title;if(label!==element.name)continue;
    matches.push({name:group.path+'.'+index+'.'+spec.path,complex:spec,rowIdentity:{sn:group.sn,title:group.title,index},rowPath:group.path+'.'+index+'.',label,option:null,...(valueRejected?{}:{search:true})});
   }}finally{await Promise.all(roots.map(h=>h.dispose()));}
  }
  fail(matches.length===1);const binding=matches[0];
  if(valueRejected)fail(mrsRejectedValueCode(binding.complex,material.text)===receipt.errorCode);
  if(receipt.errorCode==='PC_GENERIC_ACTION_UNCONFIRMED'||rejected&&!searchRejected&&!valueRejected)fail(binding.complex.mode==='dropdown');
  if(binding.complex.mode==='dropdown')fail(binding.complex.options.filter(o=>o.label===material.text).length===(rejected?0:1));
  if(rejected&&!searchRejected&&!valueRejected)fail(element.options?.length>0&&!element.options.some(o=>(typeof o==='string'?o:o.label)===material.text));
  const old=binding.name.split('.').reduce((v,k)=>v?.[k],state.before.answer.stepResumeItemAnswerDto);fail(old==null||old==='');
  const previousChildren=binding.name.split('.').slice(0,-2).reduce((v,k)=>v?.[k],state.before.answer.stepResumeItemAnswerDto);
  cell=(await owner.evaluateHandle(mrsFieldBox,binding.complex)).asElement();
  const removedUnappliedRow=!cell&&!field.required&&searchRejected&&binding.complex.mode==='major'&&binding.complex.majorIndex>0&&
   (previousChildren==null||Array.isArray(previousChildren)&&previousChildren.length<=binding.complex.majorIndex)&&
   await owner.evaluate(majorCount)===binding.complex.majorIndex&&
   state.repeatedRows?.some(r=>r.nested&&r.sn===binding.rowIdentity.sn&&r.index===binding.rowIdentity.index&&r.count===binding.complex.majorIndex)&&
   !Object.values(state.fields).some(f=>f.binding?.rowIdentity?.sn===binding.rowIdentity.sn&&f.binding.rowIdentity.index===binding.rowIdentity.index&&f.binding.complex?.majorIndex===binding.complex.majorIndex);
  // 앱이 추가했던 미확인 마지막 하위 행이 제거된 경우도 '미적용'이다. 기존 행·완료 값은 제외한다.
  fail(cell||removedUnappliedRow);
  if(searchRejected&&!removedUnappliedRow){
   fail(['school','company','major','catalog'].includes(binding.complex.mode));
   fail(await cell.evaluate((box,{spec,text})=>{
    const inputs=[...box.querySelectorAll('input')].filter(e=>e.placeholder===spec.placeholder&&!e.disabled&&!e.readOnly);
    return inputs.length===1&&inputs[0].value===text&&
     ![...box.querySelectorAll('[id="dropdown-body"] button')].some(e=>e.checkVisibility()&&e.textContent.trim()===text);
   },{spec:binding.complex,text:material.text}));
  }
  if(!removedUnappliedRow)fail(await cell.evaluate(mrsDomValue,binding.complex)===(rejected?'':material.text));await assertOwner();
  const stateSha256=genericDigest(rejected?'':material.text),expected={operationId:receipt.operationId,elementRef:receipt.elementRef,
   materialRef:receipt.materialRef,sourceSha256:material.sha256,pageUrl:page.url(),frameUrl:page.url(),
   surface:Object.fromEntries(['tag','type','role','name','context'].map(k=>[k,element[k]])),stateSha256,fieldKey:field.fieldKey,sourceRevision:material.revision,
   ...(rejected?{notApplied:true}:{}),
   protocol:{adapter:state.adapter,binding,option:null,upload:null,addressSelection:null,selection:{labelVerified:!rejected,serverCodeVerified:false}}};
  return {expected,field,binding,material,rejected,removedUnappliedRow:!!removedUnappliedRow,proof:{receipt:structuredClone(receipt),stateSha256,sourceSha256:material.sha256,
   fieldBindingSha256:genericPlanDigest(binding),verification:valueRejected?'same_live_rejected_value':rejected?'same_live_rejected_option':'same_live_selected_value',writeAttempted:false}};
 }finally{await cell?.dispose();await owner.dispose();}
}

export function recordMrsSelectionRecheck(row,result){
 const {expected,field,binding,material,proof,rejected}=result;
 row.journal.effectRechecks??=[];const prior=row.journal.effectRechecks.find(p=>p.receipt.operationId===proof.receipt.operationId);
 if(prior)fail(genericPlanDigest(prior)===genericPlanDigest(proof));else row.journal.effectRechecks.push(proof);
 row.journal.readbackExpectations??=[];const previous=row.journal.readbackExpectations.find(e=>e.operationId===expected.operationId);
 if(previous)fail(genericPlanDigest(previous)===genericPlanDigest(expected));else row.journal.readbackExpectations.push(expected);
 if(result.removedUnappliedRow){
  row.journal.removedUnappliedRows??=[];
  if(!row.journal.removedUnappliedRows.some(r=>r.operationId===proof.receipt.operationId))row.journal.removedUnappliedRows.push({
   operationId:proof.receipt.operationId,fieldBindingSha256:proof.fieldBindingSha256,writeAttempted:false,persisted:false,modelSuccess:false});
 }
 if(rejected){
  const retry=proof.receipt.errorCode==='PC_INPUT_SEARCH_REQUIRES_REVIEW'&&!result.removedUnappliedRow&&
   row.journal.authRecoveries?.some(r=>r.samePrincipal&&r.formWrites===0&&r.failedOperationId===proof.receipt.operationId);
  if(retry){
   fail(typeof material.sourceRecordRef==='string'&&typeof proof.receipt.sourceScopeKey==='string');
   row.journal.sourceBindings??={};const priorSource=row.journal.sourceBindings[proof.receipt.sourceScopeKey];
   fail(!priorSource||priorSource.sourceRecordRef===material.sourceRecordRef);
   row.journal.sourceBindings[proof.receipt.sourceScopeKey]??={sourceRecordRef:material.sourceRecordRef,
    sourceScopeKey:proof.receipt.sourceScopeKey,receipt:structuredClone(proof.receipt)};
   // 정상 재인증 뒤에도 선택값이 비어 있음을 읽었다. 완료 입력은 반복하지 않는다.
   Object.assign(field,{status:'unprocessed',stateSha256:expected.stateSha256});
   row.journal.optionalNoMaterial=(row.journal.optionalNoMaterial??[]).filter(r=>r.fieldKey!==field.fieldKey);
   row.journal.rejectedSearchRetries??=[];
   if(!row.journal.rejectedSearchRetries.some(r=>r.operationId===proof.receipt.operationId))row.journal.rejectedSearchRetries.push({
    operationId:proof.receipt.operationId,fieldKey:field.fieldKey,sourceSha256:material.sha256,writeDispatched:false});
   return;
  }
  // 빈칸의 보존만 확인했다. 자료 입력이나 선택 성공으로 기록하지 않는다.
  Object.assign(field,{status:'ambiguous',stateSha256:expected.stateSha256});
  row.journal.optionalNoMaterial??=[];
  if(!field.required&&!row.journal.optionalNoMaterial.some(r=>r.fieldKey===field.fieldKey))row.journal.optionalNoMaterial.push({
   fieldKey:field.fieldKey,elementRef:field.elementRef,sequence:row.journal.sequence,writeDispatched:false,
   reason:'WEB_ACTION_MATERIAL_UNCERTAIN',underlyingError:proof.receipt.errorCode});
  return;
 }
 row.protocol.state.fields[binding.name]={binding,operationId:expected.operationId,materialRef:material.materialRef,sourceSha256:material.sha256,text:material.text};
 row.journal.sourceBindings??={};row.journal.sourceBindings[proof.receipt.sourceScopeKey]??={sourceRecordRef:material.sourceRecordRef,
  sourceScopeKey:proof.receipt.sourceScopeKey,receipt:structuredClone(proof.receipt)};
 Object.assign(field,{status:'confirmed',stateSha256:expected.stateSha256,operationId:expected.operationId,materialRef:material.materialRef,materialRefs:[material.materialRef],effectRechecked:true});
}
