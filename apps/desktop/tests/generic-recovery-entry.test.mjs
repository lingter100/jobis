import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {genericRecoveryEntryJob,confirmGenericRecoveryEntry,runGenericActionJob} from '../src/generic-action-runner.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';

const origin='https://wins21.recruiter.co.kr',pageUrl=origin+'/v1/applicant/resume-form/12?step=2';
function fixture(){
 const expiresAt=new Date(Date.now()+120000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
 const job={id:randomUUID(),ownerId:device.ownerId,deviceId:device.deviceId,postingId:'synthetic-posting',positionId:'synthetic-position',
  applicationUrl:origin+'/career/jobs/9',state:'observing',executionMode:'generic-action.v1',expiresAt};
 const source={schema:'generic-action-job.v1',jobId:randomUUID(),programId:randomUUID(),ownerId:device.ownerId,deviceId:device.deviceId,
  protocol:{adapter:'mrs-step.v1',target:mrsTarget(pageUrl)}};
 const program={id:randomUUID(),jobId:job.id,ownerId:device.ownerId,deviceId:device.deviceId,origin,expiresAt,
  inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64),allowedActions:['click','done'],maxSteps:5,
  approvedMaterials:[],protocolRecoverySourceJobId:source.jobId};
 return {device,job,source,program};
}

test('복구 진입은 보호된 동일 작업의 MRS2 주소만 바꾸고 원래 API 작업을 보존한다',()=>{
 const f=fixture(),original=structuredClone(f),entry=genericRecoveryEntryJob(f.job,f.program,f.source,f.device);
 assert.equal(entry.applicationUrl,pageUrl);assert.deepEqual({...entry,applicationUrl:f.job.applicationUrl},f.job);assert.deepEqual(f,original);
 for(const change of [f=>f.source.ownerId='8',f=>f.source.deviceId=randomUUID(),f=>f.source.jobId=randomUUID(),
  f=>f.source.schema='other',f=>f.source.jobId=f.job.id,f=>f.source.protocol.adapter='fairy-step.v1',
  f=>f.source.protocol.target=mrsTarget(pageUrl.replace('step=2','step=3')),
  f=>f.source.protocol.target.pageUrl=pageUrl.replace('wins21','other'),f=>f.source.protocol.target.readUrl+='&changed=true',
  f=>f.job.applicationUrl='https://other.example/career/jobs/9']){
  const candidate=fixture();change(candidate);assert.throws(()=>genericRecoveryEntryJob(candidate.job,candidate.program,candidate.source,candidate.device),/PC_GENERIC_RECOVERY/);
 }
 assert.equal(genericRecoveryEntryJob(f.job,{...f.program,protocolRecoverySourceJobId:undefined},undefined,f.device),f.job);
 assert.throws(()=>genericRecoveryEntryJob(f.job,f.program,undefined,f.device),/PC_GENERIC_RECOVERY/);
});

test('runner는 페이지를 열기 전에 원장을 대조하고 API에는 공개 공고 주소를 계속 전달한다',async()=>{
 for(const invalid of [false,true]){
  const f=fixture();if(invalid)f.source.ownerId='8';const preserved=structuredClone(f.source),records=new Map([['generic-job-'+f.source.jobId,f.source]]),reads=[];
  let opens=0,results=0;
  await assert.rejects(runGenericActionJob({job:f.job,device:f.device,assertOwner:async()=>{},
   store:{read:async key=>{reads.push(key);return structuredClone(records.get(key));},write:async(key,value)=>records.set(key,structuredClone(value))},
   transport:{program:async(_device,job)=>{assert.equal(job,f.job);return f.program;},result:async(_device,job)=>{assert.equal(job,f.job);results++;return {accepted:true};}},
   jobs:{event:async()=>({...f.job,state:'observing'})},
   openPage:async entry=>{opens++;assert.ok(reads.includes('generic-job-'+f.source.jobId));assert.equal(entry.applicationUrl,pageUrl);
    assert.equal(entry.id,f.job.id);assert.equal(f.job.applicationUrl,origin+'/career/jobs/9');throw Error('PC_TEST_RECOVERY_ENTRY');}
  }),invalid?/PC_GENERIC_RECOVERY_EVIDENCE_INVALID/:/PC_TEST_RECOVERY_ENTRY/);
  assert.equal(opens,invalid?0:1);assert.equal(results,1);assert.deepEqual(records.get('generic-job-'+f.source.jobId),preserved);
 }
});

test('인증 후 같은 지원서 첫 화면에서만 쓰기 없이 기록된 단계2로 복귀한다',{timeout:30000},async()=>{
 const f=fixture(),entry=genericRecoveryEntryJob(f.job,f.program,f.source,f.device),browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext(),page=await context.newPage(),audit={readOnly:true,allowedWriteRequests:0};let reachedWrites=0;
  const visited=[];
  await context.route('**/*',async route=>{
   const request=route.request();if(!['GET','HEAD','OPTIONS'].includes(request.method())){reachedWrites++;return route.abort();}
   visited.push(request.url());return route.fulfill({contentType:'text/html',body:request.url()===pageUrl?
    '<script>fetch("/must-not-write",{method:"POST"}).catch(()=>window.writeBlocked=true)</script><p>합성 단계2</p>':'<p>합성 단계1</p>'});
  });
  await page.goto(pageUrl.replace('step=2','step=1'));
  await confirmGenericRecoveryEntry({page,audit:()=>audit},f.job,entry,async()=>{});
  await page.waitForFunction(()=>window.writeBlocked===true);assert.equal(page.url(),pageUrl);
  // 쓰기 요청은 복귀 임시 정책이나, 그 정책이 풀린 직후라면 기존 읽기 정책(위 route)이 막는다. 어느 쪽이든 전송되지 않는다.
  assert.ok(reachedWrites<=1);
  assert.deepEqual(visited,[pageUrl.replace('step=2','step=1'),pageUrl]);
  await confirmGenericRecoveryEntry({page,audit:()=>audit},f.job,entry,async()=>{});assert.equal(visited.length,2);
  await page.goto(pageUrl.replace('step=2','step=1'));assert.equal(visited.length,3,'복귀 임시 정책을 제거하고 기존 읽기 정책을 유지한다');
  for(const value of [{readOnly:false,allowedWriteRequests:0},{readOnly:true,allowedWriteRequests:1}])
   await assert.rejects(confirmGenericRecoveryEntry({page,audit:()=>value},f.job,entry,async()=>{}),/PC_GENERIC_RECOVERY_TARGET_CHANGED/);
  for(const url of [origin+'/career/jobs/9',pageUrl.replace('/12?','/13?').replace('step=2','step=1'),'https://other.example/form']){
   await page.goto(url);const count=visited.length;
   await assert.rejects(confirmGenericRecoveryEntry({page,audit:()=>audit},f.job,entry,async()=>{}),/PC_GENERIC_RECOVERY_TARGET_CHANGED/);
   assert.equal(visited.length,count);
  }
 }finally{await browser.close();}
});

test('복귀 GET의 다른 단계 리디렉션은 차단하고 임시 정책을 정리한다',{timeout:30000},async()=>{
 const f=fixture(),entry=genericRecoveryEntryJob(f.job,f.program,f.source,f.device),browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext(),page=await context.newPage(),visited=[];
  await context.route('**/*',async route=>{
   visited.push(route.request().url());return route.request().url()===pageUrl?
    route.fulfill({status:302,headers:{location:pageUrl.replace('step=2','step=3')}}):route.fulfill({contentType:'text/html',body:'<p>합성</p>'});
  });
  await page.goto(pageUrl.replace('step=2','step=1'));
  await assert.rejects(confirmGenericRecoveryEntry({page,audit:()=>({readOnly:true,allowedWriteRequests:0})},f.job,entry,async()=>{}));
  assert.equal(visited.includes(pageUrl.replace('step=2','step=3')),false);
  await page.goto(pageUrl.replace('step=2','step=1'));assert.equal(visited.at(-1),pageUrl.replace('step=2','step=1'));
 }finally{await browser.close();}
});
