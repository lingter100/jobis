import {mrsDraftManifest} from './mrs-draft-state.mjs';
import {draftManifestHash} from './draft-save-runner.mjs';

const require=ok=>{if(!ok)throw Error('PC_UPLOAD_RECOVERY_REQUIRES_REVIEW');};

/** 보호 원장에서 같은 지원자의 미연결 사진만 찾는다. 모델/웹에서 파일 UID를 받지 않는다. */
export async function recoveredGenericMrsPhoto({store,device,job,target,before,binding,material}){
 if(!binding.photo||!store.listKeys)return null;
 const manifest=(value,scope)=>{const {jobisRecruitSectors,...config}=value.config;return mrsDraftManifest({...value,config},scope,[]);};
 const candidates=[],current=manifest(before,target);
 for(const key of await store.listKeys('generic-job-')){
  const saved=await store.read(key);
  if(!saved||saved.schema!=='generic-action-job.v1'||saved.ownerId!==device.ownerId||saved.deviceId!==device.deviceId||saved.jobId===job.id)continue;
  const state=saved.protocol,proof=state?.uploads?.[binding.name];
  if(state?.adapter!=='mrs-step.v1'||state.target?.pageUrl!==target.pageUrl||!proof)continue;
  // 사이트가 4:5로 자른 사진은 저장된 파일이 승인 원본과 달라 원본 해시로 다시 확인할 수 없다. 이전 참조를 재사용하지 않고 새로 올린다
  // (2026-11-13 윈스: 재사용 확인이 PC_UPLOAD_CONTENT_MISMATCH로 멈춤).
  if(proof.siteCropped===true)continue;
  // 같은 자리의 이전 전송이 있는데 원본/신원이 달라졌으면 새 업로드로 우회하지 않는다.
  require(draftManifestHash(manifest(state.before,state.target))===draftManifestHash(current));
  require(proof.systemItem===117&&proof.sha256===material.sha256&&proof.sha256===material.file.sha256&&
   proof.name===material.file.name&&proof.size===material.file.sizeBytes&&proof.mimeType===material.file.mimeType);
  const receipts=(saved.receipts??[]).filter(r=>r.action==='upload'&&r.materialRef===material.materialRef&&r.sourceSha256===proof.sha256);
  require(receipts.length===1&&saved.acknowledgedOperations?.includes(receipts[0].operationId));
  candidates.push({...proof,recoveredFromJobId:saved.jobId,recoveredFromOperationId:receipts[0].operationId});
 }
 const unique=[...new Map(candidates.map(p=>[p.uid,p])).values()];require(unique.length<=1);
 return unique[0]??null;
}
