import {genericDigest,genericHash,genericPlanDigest,genericRequire} from './generic-action-policy.mjs';
import {eligibleMrsUntransferred} from './generic-mrs-untransferred-recheck.mjs';
import {mrsStoredAttachmentVisible} from './mrs-upload-confirmation.mjs';
import {MRS_API} from './mrs-transfer.mjs';

const fail=ok=>genericRequire(ok,'PC_GENERIC_RESUME_EFFECT_UNCONFIRMED');

/** 전송은 끝났지만 표시 확인에서 중단된 첨부를 GET으로만 검증한다. 원래 실패는 그대로 남긴다. */
export async function recheckMrsTransferred({row,receipt,observation,assertOwner,assertPublicUrl}){
 fail(eligibleMrsUntransferred(receipt)&&typeof assertPublicUrl==='function');await assertOwner();
 const page=row.session.page,state=row.journal.protocol,original=observation?.request,
  completed=state?.completedUploadFailures?.[receipt.operationId],material=row.knownMaterials.get(receipt.materialRef);
 fail(state?.adapter==='mrs-step.v1'&&row.protocol?.state===state&&page.url()===state.target.pageUrl&&
  new URL(page.url()).origin==='https://wins21.recruiter.co.kr'&&completed?.prepared===true&&completed.dispatched===true&&completed.uploaded===true&&
  completed.materialRef===receipt.materialRef&&completed.sourceSha256===receipt.sourceSha256&&material?.kind==='file'&&material.approved&&
  material.sha256===receipt.sourceSha256&&original?.siteSessionId===row.journal.siteSessionId&&original.pageRevision===receipt.pageRevision&&
  observation.ownerId===row.device.ownerId&&observation.jobId===row.job.id);
 const binding=completed.binding,upload=state.uploads[binding.name];
 fail(!binding.photo&&['TRANSCRIPT','GRADUATION'].includes(binding.field?.filePurpose)&&material.purpose===binding.field.filePurpose&&
  upload?.sha256===material.sha256&&upload.name===material.file.name&&upload.size===material.file.sizeBytes&&
  upload.mimeType===material.file.mimeType&&upload.systemItem===binding.systemItem);
 const elements=original.elements.filter(e=>e.ref===receipt.elementRef&&e.type==='file'&&!e.valuePresent);fail(elements.length===1);
 const element=elements[0],existing=row.journal.readbackExpectations?.find(e=>e.operationId===receipt.operationId);
 const fields=row.coverage.state.fields.filter(f=>existing?f.fieldKey===existing.fieldKey:
  f.elementRef===receipt.elementRef&&f.lastSeen===original.sequence&&f.kind==='file'&&!f.identityAmbiguous);fail(fields.length===1);
 const field=fields[0];fail(await mrsStoredAttachmentVisible(page,state.before.config,binding,upload));
 const token=await page.evaluate(()=>localStorage.getItem('nmrs-access-token'));fail(typeof token==='string'&&token.length>0);
 const ref=await page.context().request.get(MRS_API+'/applicant/v1/attach-file/presigned-url?fileUid='+encodeURIComponent(upload.uid),{
  maxRedirects:0,timeout:15000,headers:{Authorization:'Bearer '+token}});let signed;
 try{fail(ref.status()===200);signed=(await ref.json()).url;}finally{await ref.dispose();}
 const url=new URL(signed);fail(url.protocol==='https:'&&!url.username&&!url.password&&!url.hash);
 await assertPublicUrl(url.href);await assertOwner();
 const response=await page.context().request.get(url.href,{maxRedirects:0,timeout:15000});let bytes;
 try{fail(response.status()===200);bytes=await response.body();fail(bytes.length===upload.size&&genericHash(bytes)===material.sha256);}
 finally{bytes?.fill(0);await response.dispose();}
 await assertOwner();fail(await mrsStoredAttachmentVisible(page,state.before.config,binding,upload));
 const stateSha256=genericDigest([{name:upload.name,sizeBytes:upload.size,mimeType:upload.mimeType}]);
 const expected={operationId:receipt.operationId,elementRef:receipt.elementRef,materialRef:receipt.materialRef,sourceSha256:material.sha256,
  pageUrl:page.url(),frameUrl:page.url(),surface:Object.fromEntries(['tag','type','role','name','context'].map(k=>[k,element[k]])),stateSha256,
  fieldKey:field.fieldKey,sourceRevision:material.revision,file:{...material.file,purpose:material.purpose},
  protocol:{adapter:state.adapter,binding,option:null,upload,addressSelection:null,selection:null}};
 if(existing)fail(genericPlanDigest(existing)===genericPlanDigest(expected));
 return {expected,field,binding,material,proof:{receipt:structuredClone(receipt),stateSha256,sourceSha256:material.sha256,
  fileReferenceSha256:genericPlanDigest({uid:upload.uid}),fieldBindingSha256:genericPlanDigest(binding),
  verification:'same_live_transferred_file_bytes',writeAttempted:false}};
}
