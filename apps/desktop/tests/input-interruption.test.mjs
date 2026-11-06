import test from 'node:test';import assert from 'node:assert/strict';
import {readInputInterruption} from '../src/input-interruption.mjs';
const job={id:'11111111-1111-4111-8111-111111111111',ownerId:'1',deviceId:'d',state:'needs_review'},device={ownerId:'1',deviceId:'d'};
const receipt={fieldRef:'f',materialRef:'private-source',sha256:'a'.repeat(64),inputVerified:true,persisted:false,submissionAuthorized:false};

test('중단 기록 조회는 수량만 반환하고 원문·자료 참조·쿠키를 노출하지 않는다',async()=>{
 const record={schema:'input-interrupted.v1',ownerId:'1',deviceId:'d',inputJobId:job.id,rounds:[{fields:[{receipt,lastVerifiedState:{value:'private-value'}}]}],transferredUploads:[{path:'private-file'}],cookie:'private-cookie'};
 const result=await readInputInterruption({store:{read:async()=>record},device,job});
 assert.deepEqual(result,{source:'protected_values',confirmedFieldCount:1,transferredFileCount:1,valuesPreserved:true,automaticReplayAllowed:false,persistence:'unverified'});
 assert.equal(JSON.stringify(result).includes('private'),false);
});

test('다른 회원·기기·실행 중 작업은 보호 기록을 읽기 전에 거절한다',async()=>{
 let reads=0;const store={read:async()=>{reads++;return null;}};
 for(const next of [{...job,ownerId:'2'},{...job,deviceId:'other'},{...job,state:'applying'},{...job,id:'../../secret'}])
  await assert.rejects(()=>readInputInterruption({store,device,job:next}),/UNAVAILABLE/);
 assert.equal(reads,0);
});

test('이전 영수증 전용 기록과 기록 없음은 입력값 보존으로 승격하지 않는다',async()=>{
 const legacy={ownerId:'1',jobId:job.id,receipts:[receipt],transferredUploads:[]};
 const result=await readInputInterruption({store:{read:async key=>key.startsWith('input-job-')?legacy:null},device,job});
 assert.equal(result.source,'receipts_only');assert.equal(result.confirmedFieldCount,1);assert.equal(result.valuesPreserved,false);
 const none=await readInputInterruption({store:{read:async()=>null},device,job});assert.equal(none.source,'none');assert.equal(none.persistence,'unverified');
 legacy.ownerId='2';await assert.rejects(()=>readInputInterruption({store:{read:async key=>key.startsWith('input-job-')?legacy:null},device,job}),/UNAVAILABLE/);
});
