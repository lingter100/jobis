import {genericDigest,genericHash,genericPlanDigest,genericRequire} from './generic-action-policy.mjs';
import {mrsPhotoBinding,mrsPhotoSurface} from './mrs-photo.mjs';
import {MRS_API} from './mrs-transfer.mjs';

const fail=ok=>genericRequire(ok,'PC_GENERIC_RESUME_EFFECT_UNCONFIRMED');
const resource=value=>{const url=new URL(value);fail(url.protocol==='https:'&&!url.username&&!url.password&&!url.hash);
 for(const name of ['X-Amz-Algorithm','X-Amz-Credential','X-Amz-Date','X-Amz-Expires','X-Amz-SignedHeaders','X-Amz-Signature','X-Amz-Security-Token'])url.searchParams.delete(name);
 url.searchParams.sort();return url.href;};
/** 전송하지 않은 기존 사진 참조만 읽어 확인한다. 원래 실패 영수증은 수정하지 않는다. */
export function eligibleMrsEffect(receipt){
 const p=receipt?.protocolUpload,n=receipt?.networkFailure;
 return receipt?.status==='needs_review'&&receipt.action==='upload'&&receipt.verified===true&&
  receipt.uploadCompleteVerified===true&&receipt.submissionAuthorized===false&&!receipt.saveRequested&&!receipt.stepSaveRequested&&
  !receipt.fileMaterials&&!receipt.network&&receipt.errorCode==='PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED'&&
  p?.reusedReference===true&&p.externalUploadRequests===0&&p.sourceSha256===receipt.sourceSha256&&p.inputSourceSha256===receipt.sourceSha256&&
  n?.blockedReasons?.length===1&&n.blockedReasons[0]==='PC_LOGIN_EXPIRED'&&n.ended===false&&n.expired===false&&
  ['browserPending','pendingRequests','blockedExternalRequests','blockedAuthenticationRequests'].every(k=>n[k]===0);
}

export async function recheckMrsPhotoEffect({row,receipt,observation,assertOwner,assertPublicUrl}){
 fail(eligibleMrsEffect(receipt)&&typeof assertPublicUrl==='function');
 const page=row.session.page,state=row.journal.protocol;
 fail(state?.adapter==='mrs-step.v1'&&row.protocol?.state===state&&new URL(page.url()).origin==='https://wins21.recruiter.co.kr'&&page.url()===state.target.pageUrl);
 const basic=mrsPhotoBinding(state.before.config),name=basic.path.join('.'),upload=state.uploads[name],material=row.knownMaterials.get(receipt.materialRef);
 fail(material?.kind==='file'&&material.purpose==='PHOTO'&&material.sha256===receipt.sourceSha256&&upload?.sha256===material.sha256&&
  upload.systemItem===117&&upload.name===material.file.name&&upload.size===material.file.sizeBytes&&upload.mimeType===material.file.mimeType&&
  genericPlanDigest({uid:upload.uid})===receipt.protocolUpload.referenceSha256);
 const existing=(row.journal.readbackExpectations??[]).find(e=>e.operationId===receipt.operationId);
 const original=observation?.request;
 fail(observation?.ownerId===row.device.ownerId&&observation.jobId===row.job.id&&original.siteSessionId===row.journal.siteSessionId&&
  original.pageRevision===receipt.pageRevision&&original.sequence<=row.sequence);
 const elements=original.elements.filter(e=>e.ref===receipt.elementRef&&e.type==='file'&&e.name==='증명사진');fail(elements.length===1);
 const element=elements[0],fields=row.coverage.state.fields.filter(f=>existing?f.fieldKey===existing.fieldKey:
  f.elementRef===receipt.elementRef&&f.lastSeen===original.sequence&&f.kind==='file'&&!f.identityAmbiguous);
 fail(fields.length===1);const field=fields[0];
 await assertOwner();const group=await page.locator(`[id="${basic.groupSn}"]`).elementHandle();fail(group);
 let surface;try{surface=await group.evaluate(mrsPhotoSurface);}finally{await group.dispose();}
 fail(surface?.empty===false&&surface.src);
 resource(surface.src);await assertOwner();
 // 표시 URL의 서명만 만료될 수 있다. 기존 UID를 읽는 공식 조회로 새 서명만 받고 파일 신원은 대조한다.
 const token=await page.evaluate(()=>localStorage.getItem('nmrs-access-token'));fail(typeof token==='string'&&token.length>0);
 const reference=await page.context().request.get(MRS_API+'/applicant/v1/attach-file/presigned-url?fileUid='+encodeURIComponent(upload.uid),{
  maxRedirects:0,timeout:15000,headers:{Authorization:'Bearer '+token}});let signed;
 try{fail(reference.status()===200);signed=(await reference.json()).url;}finally{await reference.dispose();}
 fail(resource(signed)===resource(surface.src));
 const url=new URL(signed);await assertPublicUrl(url.href);await assertOwner();
 // 문서의 표시 URL에만 GET을 보낸다. 멈춘 브라우저의 쓰기 차단은 그대로 유지한다.
 const response=await page.context().request.get(url.href,{maxRedirects:0,timeout:15000});let bytes;
 try{fail(response.status()===200);bytes=await response.body();fail(bytes.length===upload.size&&genericHash(bytes)===upload.sha256);}
 finally{bytes?.fill(0);await response.dispose();}
 await assertOwner();const again=await page.locator(`[id="${basic.groupSn}"]`).evaluate(mrsPhotoSurface);
 fail(genericPlanDigest(again)===genericPlanDigest(surface));
 const value=[{name:upload.name,sizeBytes:upload.size,mimeType:upload.mimeType}],stateSha256=genericDigest(value);
 fail(stateSha256===receipt.afterStateSha256);
 const binding={...basic,name,photo:true,field:{kind:'FILE',label:'증명사진',filePurpose:'PHOTO'}};
 const expected={operationId:receipt.operationId,elementRef:receipt.elementRef,materialRef:receipt.materialRef,sourceSha256:material.sha256,
  pageUrl:page.url(),frameUrl:page.url(),surface:Object.fromEntries(['tag','type','role','name','context'].map(k=>[k,element[k]])),stateSha256,
  fieldKey:field.fieldKey,sourceRevision:material.revision,file:{...material.file,purpose:material.purpose},
  protocol:{adapter:state.adapter,binding,option:null,upload,addressSelection:null,selection:null}};
 if(existing)fail(genericPlanDigest(existing)===genericPlanDigest(expected));
 return {expected,field,binding,material,proof:{receipt:structuredClone(receipt),stateSha256,sourceSha256:material.sha256,
  fileReferenceSha256:receipt.protocolUpload.referenceSha256,verification:'same_live_file_bytes',writeAttempted:false}};
}

export function recordMrsEffectRecheck(row,result){
 const {expected,field,binding,material,proof}=result;
 row.journal.effectRechecks??=[];
 const previous=row.journal.effectRechecks.find(p=>p.receipt.operationId===proof.receipt.operationId);
 if(previous)fail(genericPlanDigest(previous)===genericPlanDigest(proof));else row.journal.effectRechecks.push(proof);
 row.journal.readbackExpectations??=[];
 if(!row.journal.readbackExpectations.some(e=>e.operationId===expected.operationId))row.journal.readbackExpectations.push(expected);
 row.protocol.state.fields[binding.name]={binding,operationId:expected.operationId,materialRef:material.materialRef,
  sourceSha256:material.sha256,text:null,file:true};
 Object.assign(field,{status:'confirmed',stateSha256:expected.stateSha256,operationId:expected.operationId,
  materialRef:material.materialRef,materialRefs:[material.materialRef],effectRechecked:true});
}
