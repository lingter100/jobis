import {readMrsState,normalizeMrs,mrsDraftManifest} from './mrs-draft-state.mjs';
import {mrsTarget,mrsFileBinding} from './mrs-transfer.mjs';
import {mrsBasicCatalog,mrsBasicStored} from './mrs-basic-fields.mjs';
import {confirmedMrsComplex,mrsComplexStored} from './mrs-complex-fields.mjs';
import {confirmedMrsQuestion} from './mrs-question-fields.mjs';
import {verifyMrsAddressValue} from './mrs-address.mjs';
import {genericDigest,genericHash,genericRequire,genericPlanDigest} from './generic-action-policy.mjs';

const fail=(ok)=>genericRequire(ok,'PC_GENERIC_PROTOCOL_READBACK_CHANGED');
const at=(data,path)=>path.reduce((v,k)=>v?.[k],data);

/** 다음 단계 진입 전 저장 DTO 전체를 새 연결에서 대조한다. 파일 재다운로드 검증과는 별개다. */
export async function verifyGenericMrsStepReadback({sourcePage,openReadback,state,check}){
 fail(state?.draft&&typeof openReadback==='function');let session,blocked=0;
 try{
  await check();session=await openReadback({sourcePage,applicationUrl:state.target.pageUrl});
  const audit=()=>session.audit?.();
  fail(session.page.context()!==sourcePage.context()&&audit()?.readOnly===true&&audit().allowedWriteRequests===0);
  fail(session.page.url()===state.target.pageUrl);
  // 새 연결의 초기 요청도 openReadback 정책이 차단한다. 추가 조회에는 GET 계열만 허용한다.
  await session.page.context().route('**/*',route=>{
   if(!['GET','HEAD','OPTIONS'].includes(route.request().method())){blocked++;return route.abort();}
   return route.fallback();
  });
  const current=await readMrsState(session.page,state.target);
  const manifest=mrsDraftManifest(current,state.target,state.draft.fields,state.draft.assignedRows);
  fail(genericPlanDigest(manifest)===genericPlanDigest(state.draft.after));
  await check();fail(audit().allowedWriteRequests===0);
  return {schemaVersion:'mrs-step-readback.v1',status:'verified',freshContext:true,writeRequests:0,
   blockedWriteRequests:blocked+(audit().blockedWriteRequests??0),pageUrlSha256:genericHash(state.target.pageUrl),
   manifestSha256:genericPlanDigest(manifest),manifest,verificationLevel:'stored_values_and_file_references',wholeFormComplete:false};
 }finally{await session?.close();}
}

/** 파일 참조와 실제 받은 바이트를 별도 검증한다. GET 실패는 파일 저장 성공으로 바꾸지 않는다. */
export async function readMrsFileBytes(page,upload,allowFile,{includeBytes=false}={}){
 let url;
 try{
  url=await page.evaluate(async uid=>{const token=localStorage.getItem('nmrs-access-token');if(!token)throw Error('PC_LOGIN_REQUIRED');
   const r=await fetch('https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/presigned-url?fileUid='+encodeURIComponent(uid),{
    headers:{Authorization:'Bearer '+token},credentials:'include',redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('unavailable');const d=await r.json();return d.url;},upload.uid);
  const parsed=new URL(url);fail(parsed.protocol==='https:'&&!parsed.username&&!parsed.password&&!parsed.hash);
  await allowFile(url);
  const result=await page.evaluate(async({url,size,includeBytes})=>{
   const r=await fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok||!r.body)return null;
   const reader=r.body.getReader(),parts=[];let length=0;
   try{for(;;){const item=await reader.read();if(item.done)break;length+=item.value.length;if(length>size)return {length,sha256:null};parts.push(item.value);}}
   finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   const bytes=new Uint8Array(length);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
   const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
   const retained=includeBytes?Array.from(bytes):undefined;bytes.fill(0);parts.forEach(p=>p.fill(0));
   return {length,sha256,...(retained?{bytes:retained}:{})};
  },{url,size:upload.size,includeBytes});
  if(result){const matches=result.length===upload.size&&result.sha256===upload.sha256;
   const bytes=matches&&includeBytes?Buffer.from(result.bytes):undefined;result.bytes?.fill(0);
   return {status:matches?'bytes_match':'mismatch',verificationLevel:'bytes',...(bytes?{bytes}:{})};}
 }catch{/* 참조 조회만 확인됐으며 원본 바이트 일치를 주장하지 않는다. */}
 return {status:'missing',verificationLevel:'none',referenceVerified:true,bytesVerified:false};
}

export async function readGenericMrsExpectations(page,expectations,{allowFile}={}){
 const target=mrsTarget(page.url()),current=await readMrsState(page,target),data=normalizeMrs(current.answer.stepResumeItemAnswerDto);
 const catalog=target.step==='1'?mrsBasicCatalog(current.config):[],fields=[],files=[];
 for(const expected of expectations){
  const proof=expected.protocol,b=proof?.binding;fail(proof?.adapter==='mrs-step.v1'&&expected.pageUrl===target.pageUrl&&b);
  const base={operationId:expected.operationId,materialRef:expected.materialRef,sourceSha256:expected.sourceSha256};
  if(expected.file){
   const binding=mrsFileBinding(current.config,b.field);fail(binding.systemItem===b.systemItem&&genericPlanDigest(binding.path)===genericPlanDigest(b.path));
   const saved=at(data,b.path),upload=proof.upload;
   const matches=upload?.sha256===expected.sourceSha256&&upload.size===expected.file.sizeBytes&&upload.name===expected.file.name&&
    (b.photo?saved===upload.uid:saved?.attachFileUid===upload.uid&&saved?.attachFileName===upload.name);
   if(!matches){files.push({...base,status:'mismatch',verificationLevel:'none'});continue;}
   files.push({...base,...(allowFile?await readMrsFileBytes(page,upload,allowFile):{status:'missing',verificationLevel:'none',referenceVerified:true,bytesVerified:false})});
  }else{
   let value,spec;
   if(b.question){fail(target.step==='4');spec=confirmedMrsQuestion(current.config,b.name);fail(genericPlanDigest(spec)===genericPlanDigest(b.question));
    value=at(data,spec.path)??'';fail(typeof value==='string');
   }else if(b.complex){fail(['2','3'].includes(target.step));spec=confirmedMrsComplex(current.config,b.name);fail(genericPlanDigest(spec)===genericPlanDigest(b.complex));
    value=mrsComplexStored(at(data,b.name.split('.')),spec);
   }else{const matched=catalog.filter(s=>s.name===b.name);fail(matched.length===1&&genericPlanDigest(matched[0])===genericPlanDigest(b.basic));
    spec=b.basic;value=b.basic.mode==='address'&&proof.addressSelection?
     verifyMrsAddressValue(at(data,b.basic.path),at(data,['addressGroupResumeItemAnswers','currentAddress','zipCode']),proof.addressSelection):
     mrsBasicStored(at(data,b.basic.path),b.basic);}
   if(proof.option){fail(spec.options.filter(o=>genericPlanDigest(o)===genericPlanDigest(proof.option)).length===1&&genericHash(proof.option.label)===expected.sourceSha256);value=value===proof.option.label;}
   const stateSha256=genericDigest(value);fields.push({...base,stateSha256,status:stateSha256===expected.stateSha256?'exact_match':'mismatch'});
  }
 }
 return {fields,files,current};
}
