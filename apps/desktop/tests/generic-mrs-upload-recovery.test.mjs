import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveredGenericMrsPhoto} from '../src/generic-mrs-upload-recovery.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';

test('범용 사진 복구는 이전 실패를 성공으로 바꾸지 않고 같은 신원·원본의 단일 참조를 찾는다',async()=>{
 const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1');
 const before={config:{item:{}},answer:{recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic'}}},principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic'}}}};
 const binding={photo:true,name:'basicInfoGroupAnswers.resumePictureFileUid'},proof={uid:'synthetic-uid',name:'synthetic.png',mimeType:'image/png',sha256:'a'.repeat(64),size:33,systemItem:117};
 const material={materialRef:'photo',sha256:proof.sha256,file:{name:proof.name,mimeType:proof.mimeType,sizeBytes:33,sha256:proof.sha256}};
 const saved={schema:'generic-action-job.v1',ownerId:'1',deviceId:'pc',jobId:'old',acknowledgedOperations:['op'],receipts:[{action:'upload',materialRef:'photo',sourceSha256:proof.sha256,operationId:'op',status:'needs_review'}],protocol:{adapter:'mrs-step.v1',target,before,uploads:{[binding.name]:proof}}};
 let records=[saved];const store={listKeys:async prefix=>{assert.equal(prefix,'generic-job-');return records.map((_,i)=>String(i));},read:async key=>records[Number(key)]};
 const args={store,device:{ownerId:'1',deviceId:'pc'},job:{id:'new'},target,before,binding,material};
 const read=()=>recoveredGenericMrsPhoto(args),original=JSON.stringify(saved);
 assert.equal((await read()).uid,proof.uid);assert.equal((await read()).recoveredFromJobId,'old');assert.equal(JSON.stringify(saved),original);
 for(const key of ['ownerId','deviceId']){records=[{...saved,[key]:'other'}];assert.equal(await read(),null);}
 records=[structuredClone(saved)];records[0].protocol.before.principal.stepResumeItemAnswerDto.basicInfoGroupAnswers.name='other';await assert.rejects(read,/REQUIRES_REVIEW/);
 records=[{...saved,acknowledgedOperations:[]}];await assert.rejects(read,/REQUIRES_REVIEW/);
 records=[saved,{...saved,jobId:'old2',protocol:{...saved.protocol,uploads:{[binding.name]:{...proof,uid:'other'}}}}];await assert.rejects(read,/REQUIRES_REVIEW/);
 records=[saved];args.material={...material,sha256:'b'.repeat(64)};await assert.rejects(read,/REQUIRES_REVIEW/);
});
