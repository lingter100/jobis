import {genericDigest,genericPlanDigest,genericRequire} from './generic-action-policy.mjs';
import {mrsComplexCatalog,mrsRowElements,mrsFieldBox,mrsDomValue} from './mrs-complex-fields.mjs';

const fail=ok=>genericRequire(ok,'PC_GENERIC_RESUME_SELECTION_UNCONFIRMED');
const retainedRowIndex=new Function('root','args',`const rows=(${mrsRowElements.toString()})(root,args.title);return rows.indexOf(args.owner);`);
export const eligibleMrsSelection=receipt=>receipt?.status==='needs_review'&&['fill','select'].includes(receipt.action)&&
 (receipt.errorCode==='PC_EXACT_FILL_MISMATCH'||receipt.action==='select'&&receipt.errorCode==='PC_GENERIC_ACTION_UNCONFIRMED')&&receipt.writeAttempted===true&&receipt.submissionAuthorized===false&&
 receipt.materialRef?.startsWith('profile:')&&receipt.sourceScopeKey&&!receipt.network&&!receipt.networkFailure&&
 !receipt.saveRequested&&!receipt.stepSaveRequested&&!receipt.fileMaterials;

/** 선택 클릭은 반복하지 않는다. 당시 관찰·같은 행·현재 선택 칩·원본이 모두 같은 경우만 별도 근거를 남긴다. */
export async function recheckMrsSelectionEffect({row,receipt,observation,assertOwner}){
 fail(eligibleMrsSelection(receipt));await assertOwner();
 const page=row.session.page,state=row.journal.protocol,original=observation?.request,material=row.knownMaterials.get(receipt.materialRef);
 fail(state?.adapter==='mrs-step.v1'&&row.protocol?.state===state&&page.url()===state.target.pageUrl&&
  new URL(page.url()).origin==='https://wins21.recruiter.co.kr'&&original?.siteSessionId===row.journal.siteSessionId&&
  original.pageRevision===receipt.pageRevision&&observation.ownerId===row.device.ownerId&&observation.jobId===row.job.id&&
  material?.approved&&material.kind==='profile'&&material.sha256===receipt.sourceSha256&&typeof material.text==='string');
 const elements=original.elements.filter(e=>e.ref===receipt.elementRef&&e.role==='combobox'&&e.valuePresent===false);fail(elements.length===1);
 const element=elements[0],fields=row.coverage.state.fields.filter(f=>f.scopeKey===receipt.sourceScopeKey&&f.label===element.name&&
  !f.identityAmbiguous&&f.firstSeen<=original.sequence);fail(fields.length===1);const field=fields[0];
 const owner=await row.coverage.retainedScope(page,receipt.sourceScopeKey);fail(owner);let cell;
 try{
  const matches=[];
  for(const group of mrsComplexCatalog(state.before.config)){
   const roots=await page.locator(`[id="${group.sn}"]`).elementHandles();
   try{if(roots.length!==1)continue;const index=await roots[0].evaluate(retainedRowIndex,{owner,title:group.title});if(index<0)continue;
   for(const spec of group.fields.filter(s=>['school','company','catalog','dropdown'].includes(s.mode))){
    const label=group.scope+' '+(index+1)+' '+group.title+' '+spec.title;if(label!==element.name)continue;
    matches.push({name:group.path+'.'+index+'.'+spec.path,complex:spec,rowIdentity:{sn:group.sn,title:group.title,index},rowPath:group.path+'.'+index+'.',label,option:null,search:true});
   }}finally{await Promise.all(roots.map(h=>h.dispose()));}
  }
  fail(matches.length===1);const binding=matches[0];
  if(receipt.errorCode==='PC_GENERIC_ACTION_UNCONFIRMED')fail(binding.complex.mode==='dropdown');
  if(binding.complex.mode==='dropdown')fail(binding.complex.options.filter(o=>o.label===material.text).length===1);
  const old=binding.name.split('.').reduce((v,k)=>v?.[k],state.before.answer.stepResumeItemAnswerDto);fail(old==null||old==='');
  cell=(await owner.evaluateHandle(mrsFieldBox,binding.complex)).asElement();fail(cell);
  fail(await cell.evaluate(mrsDomValue,binding.complex)===material.text);await assertOwner();
  const stateSha256=genericDigest(material.text),expected={operationId:receipt.operationId,elementRef:receipt.elementRef,
   materialRef:receipt.materialRef,sourceSha256:material.sha256,pageUrl:page.url(),frameUrl:page.url(),
   surface:Object.fromEntries(['tag','type','role','name','context'].map(k=>[k,element[k]])),stateSha256,fieldKey:field.fieldKey,sourceRevision:material.revision,
   protocol:{adapter:state.adapter,binding,option:null,upload:null,addressSelection:null,selection:{labelVerified:true,serverCodeVerified:false}}};
  return {expected,field,binding,material,proof:{receipt:structuredClone(receipt),stateSha256,sourceSha256:material.sha256,
   fieldBindingSha256:genericPlanDigest(binding),verification:'same_live_selected_value',writeAttempted:false}};
 }finally{await cell?.dispose();await owner.dispose();}
}

export function recordMrsSelectionRecheck(row,result){
 const {expected,field,binding,material,proof}=result;
 row.journal.effectRechecks??=[];const prior=row.journal.effectRechecks.find(p=>p.receipt.operationId===proof.receipt.operationId);
 if(prior)fail(genericPlanDigest(prior)===genericPlanDigest(proof));else row.journal.effectRechecks.push(proof);
 row.journal.readbackExpectations??=[];const previous=row.journal.readbackExpectations.find(e=>e.operationId===expected.operationId);
 if(previous)fail(genericPlanDigest(previous)===genericPlanDigest(expected));else row.journal.readbackExpectations.push(expected);
 row.protocol.state.fields[binding.name]={binding,operationId:expected.operationId,materialRef:material.materialRef,sourceSha256:material.sha256,text:material.text};
 row.journal.sourceBindings??={};row.journal.sourceBindings[proof.receipt.sourceScopeKey]??={sourceRecordRef:material.sourceRecordRef,
  sourceScopeKey:proof.receipt.sourceScopeKey,receipt:structuredClone(proof.receipt)};
 Object.assign(field,{status:'confirmed',stateSha256:expected.stateSha256,operationId:expected.operationId,materialRef:material.materialRef,materialRefs:[material.materialRef],effectRechecked:true});
}
