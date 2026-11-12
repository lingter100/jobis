import {genericDigest,genericPlanDigest,genericRequire} from './generic-action-policy.mjs';
import {captureGenericActionPage} from './generic-action-observer.mjs';
import {assertGenericAttachmentAreaEmpty} from './generic-file-selection.mjs';

const fail=ok=>genericRequire(ok,'PC_GENERIC_RESUME_EFFECT_UNCONFIRMED');
export const eligibleMrsUntransferred=receipt=>receipt?.status==='needs_review'&&receipt.action==='upload'&&
 receipt.errorCode==='PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED'&&receipt.writeAttempted===true&&receipt.submissionAuthorized===false&&
 !receipt.verified&&!receipt.uploadCompleteVerified&&!receipt.saveRequested&&!receipt.stepSaveRequested&&
 !receipt.network&&!receipt.networkFailure&&!receipt.protocolUpload&&!receipt.fileMaterials;

/** 전송 준비/허가/전송이 없었던 실패만 빈 첨부칸으로 확인한다. 새 실행에는 새 중앙 허가가 필요하다. */
export async function recheckMrsUntransferred({row,receipt,observation,assertOwner}){
 fail(eligibleMrsUntransferred(receipt));await assertOwner();
 const page=row.session.page,state=row.journal.protocol,original=observation?.request,
  pending=state?.untransferredUploads?.[receipt.operationId],material=row.knownMaterials.get(receipt.materialRef);
 fail(state?.adapter==='mrs-step.v1'&&row.protocol?.state===state&&page.url()===state.target.pageUrl&&
  new URL(page.url()).origin==='https://wins21.recruiter.co.kr'&&pending&&pending.prepared===false&&pending.dispatched===false&&pending.uploaded===false&&
  !state.uploads[pending.binding.name]&&!state.fields[pending.binding.name]&&material?.kind==='file'&&material.approved&&
  pending.materialRef===receipt.materialRef&&pending.sourceSha256===receipt.sourceSha256&&material.sha256===receipt.sourceSha256&&
  original?.siteSessionId===row.journal.siteSessionId&&original.pageRevision===receipt.pageRevision&&
  observation.ownerId===row.device.ownerId&&observation.jobId===row.job.id);
 const elements=original.elements.filter(e=>e.ref===receipt.elementRef&&e.type==='file'&&!e.valuePresent);fail(elements.length===1);
 const existing=row.journal.readbackExpectations?.find(e=>e.operationId===receipt.operationId);
 const fields=row.coverage.state.fields.filter(f=>(existing?f.fieldKey===existing.fieldKey:f.elementRef===receipt.elementRef&&f.lastSeen===original.sequence)&&f.kind==='file'&&!f.identityAmbiguous);
 fail(fields.length===1);const field=fields[0],element=elements[0],binding=pending.binding;
 fail(binding.path.reduce((v,k)=>v?.[k],state.before.answer.stepResumeItemAnswerDto)==null);
 const snapshot=await captureGenericActionPage(page,{allowedOrigin:row.program.origin,ownerId:row.device.ownerId,jobId:row.job.id,
  siteSessionId:row.journal.siteSessionId,assertCurrent:assertOwner,protocol:row.protocol});
 try{
  const matches=[...snapshot.targets.values()].filter(t=>t.protocolBinding&&genericPlanDigest(t.protocolBinding)===genericPlanDigest(binding));
  fail(matches.length===1&&Array.isArray(matches[0].meta.state)&&matches[0].meta.state.length===0);
  await assertGenericAttachmentAreaEmpty(matches[0]);await assertOwner();
  const stateSha256=genericDigest([]),expected={operationId:receipt.operationId,elementRef:receipt.elementRef,
   materialRef:receipt.materialRef,sourceSha256:material.sha256,pageUrl:page.url(),frameUrl:page.url(),
   surface:Object.fromEntries(['tag','type','role','name','context'].map(k=>[k,element[k]])),stateSha256,fieldKey:field.fieldKey,
   sourceRevision:material.revision,notApplied:true,file:{...material.file,purpose:material.purpose},
   protocol:{adapter:state.adapter,binding,option:null,upload:null,addressSelection:null}};
  return {expected,field,proof:{receipt:structuredClone(receipt),stateSha256,sourceSha256:material.sha256,
   fieldBindingSha256:genericPlanDigest(binding),verification:'same_live_untransferred_file',writeAttempted:false}};
 }finally{await snapshot.close();}
}

export function recordMrsUntransferred(row,{expected,field,proof}){
 row.journal.effectRechecks??=[];const previous=row.journal.effectRechecks.find(p=>p.receipt.operationId===proof.receipt.operationId);
 if(previous)fail(genericPlanDigest(previous)===genericPlanDigest(proof));else row.journal.effectRechecks.push(proof);
 row.journal.readbackExpectations??=[];const prior=row.journal.readbackExpectations.find(e=>e.operationId===expected.operationId);
 if(prior)fail(genericPlanDigest(prior)===genericPlanDigest(expected));else row.journal.readbackExpectations.push(expected);
 Object.assign(field,{status:'unprocessed',stateSha256:expected.stateSha256});
}
