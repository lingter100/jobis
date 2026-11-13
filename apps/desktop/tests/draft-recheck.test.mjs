import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {runDraftRecheckCycle} from '../src/draft-recheck-runner.mjs';
import {mrsReadbackFields} from '../src/mrs-readback.mjs';
import {mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {mrsHash,mrsTarget} from '../src/mrs-transfer.mjs';
import {inputReadbackRequestAllowed} from '../src/input-page-policy.mjs';

const expiresAt=new Date(Date.now()+600000).toISOString();
const device={deviceId:randomUUID(),ownerId:'1',expiresAt};
function scenario(){
  const cache=new Map(),calls=[],controller=new AbortController();
  const job={id:randomUUID(),draftId:randomUUID(),ownerId:'1',deviceId:device.deviceId,leaseToken:'a'.repeat(64),approvalHash:'b'.repeat(64),expiresAt,state:'running',readOnly:true,applicationUrl:'https://wins21.recruiter.co.kr/v1/applicant/resume-form/1?step=2'};
  const args={device,signal:controller.signal,store:{read:async k=>structuredClone(cache.get(k)),write:async(k,v)=>{cache.set(k,structuredClone(v));}},
    assertOwner:async()=>{},client:{claim:async()=>{calls.push('claim');return {recheck:job};},check:async()=>{calls.push('check');},result:async(d,id,body)=>{calls.push('result');assert.equal(body.writeAttempted,false);assert.equal(body.submissionAuthorized,false);return {id,draftId:job.draftId,readOnly:true,state:body.errorCode?'needs_review':'readback_verified'};}},
    openReadback:async()=>{calls.push('open');return {close:async()=>{calls.push('close');},audit:()=>({readOnly:true,allowedWriteRequests:0})};},read:async()=>{calls.push('read');return {fields:[{key:'test',sha256:'c'.repeat(64)}]};}};
  return {args,job,calls,cache,controller};
}
test('fresh read, immutable observation receipt and no input methods',async()=>{
  const s=scenario();assert.equal(await runDraftRecheckCycle(s.args),true);
  assert.deepEqual(s.calls,['claim','check','open','check','read','check','close','result']);
  const done=s.cache.get('draft-recheck-'+s.job.id);assert.equal(done.phase,'finished');assert.equal(done.leaseToken,undefined);assert.equal(done.audit.allowedWriteRequests,0);
});
test('lost result response retries the same receipt after restart without opening browser',async()=>{
  const s=scenario(),deliver=s.args.client.result;let first=true;const sent=[];
  s.args.client.result=async(...args)=>{sent.push(structuredClone(args[2]));if(first){first=false;throw Error('offline');}return deliver(...args);};
  await assert.rejects(runDraftRecheckCycle(s.args),/offline/);await runDraftRecheckCycle(s.args);
  assert.deepEqual(sent[0],sent[1]);assert.equal(s.calls.filter(c=>c==='open').length,1);assert.equal(s.calls.filter(c=>c==='read').length,1);
});
test('interrupted read is reported after restart without repeating completed reads',async()=>{
  const s=scenario();s.args.read=async()=>{s.controller.abort();s.controller.signal.throwIfAborted();};
  await assert.rejects(runDraftRecheckCycle(s.args));s.args.signal=new AbortController().signal;
  await runDraftRecheckCycle(s.args);assert.equal(s.calls.filter(c=>c==='open').length,1);
  assert.equal(s.cache.get('draft-recheck-'+s.job.id).result.errorCode,'PC_DRAFT_RECHECK_INTERRUPTED');
});
test('expired login reports needs review without any login or write action',async()=>{
  const s=scenario();s.args.read=async()=>{throw Error('PC_LOGIN_REQUIRED');};await runDraftRecheckCycle(s.args);
  assert.equal(s.cache.get('draft-recheck-'+s.job.id).result.errorCode,'PC_DRAFT_RECHECK_LOGIN_REQUIRED');
});

test('쓰기 가능한 연결의 관찰과 다음 주소는 전송하지 않고 보류한다',async()=>{
 const s=scenario();s.args.openReadback=async()=>({close:async()=>{},audit:()=>({readOnly:false,allowedWriteRequests:1})});
 s.args.readNextUrl=async()=>'https://kimm.fairy.im/application/application-forms/1?page=3';
 await runDraftRecheckCycle(s.args);const result=s.cache.get('draft-recheck-'+s.job.id).result;
 assert.equal(result.observation,null);assert.equal(result.nextUrl,undefined);assert.equal(result.errorCode,'PC_DRAFT_RECHECK_UNAVAILABLE');
});
test('owner change and cancellation stop read work',async()=>{
  const s=scenario();s.args.assertOwner=async()=>{throw Error('PC_APP_ACCOUNT_CHANGED');};
  await assert.rejects(runDraftRecheckCycle(s.args),/ACCOUNT_CHANGED/);assert.deepEqual(s.calls,[]);
  const t=scenario();t.args.client.check=async()=>{throw Object.assign(Error('cancelled'),{status:409});};
  t.args.client.result=async()=>{throw Object.assign(Error('cancelled'),{status:409});};
  await runDraftRecheckCycle(t.args);assert.equal(t.calls.includes('open'),false);assert.equal(t.cache.get('draft-recheck-'+t.job.id).phase,'recheck_stopped');
});
test('read-only network policy excludes keepLogin, upload, dictionary and save POST/PUT',()=>{
  for(const method of ['POST','PUT','PATCH','DELETE'])for(const url of ['https://wins21.recruiter.co.kr/app/applicant/v2/keepLogin','https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/step2'])
    assert.equal(inputReadbackRequestAllowed({url:()=>url,method:()=>method,isNavigationRequest:()=>false},'https://wins21.recruiter.co.kr'),false);
  assert.equal(inputReadbackRequestAllowed({url:()=> 'https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/step2?recruitNoticeSn=1',method:()=> 'GET',isNavigationRequest:()=>false},'https://wins21.recruiter.co.kr'),true);
});
test('old approval keys map to current repeated schools and canonical dates, never to answers by position',()=>{
  const state={config:{item:{childrenItemList:[{itemSn:141,sn:99,title:'대학교',activeStatus:'ACTIVE',childrenItemList:[
    {itemSn:1042,title:'학교명',questionType:'SEARCH',activeStatus:'ACTIVE',searchQuestion:{placeholder:'학교 검색'}},
    {itemSn:1039,title:'재학기간',questionType:'DATE',activeStatus:'ACTIVE',dateQuestion:{questionDateType:'PERIOD',questionDateFormat:'YEAR_MONTH',contentList:[{sortOrder:0,placeholder:'시작'},{sortOrder:1,placeholder:'종료'}]}},
  ]}]}},principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'합성'}}},answer:{recruitNoticeSn:1,stepResumeItemAnswerDto:{collegeGroupAnswers:[0,1].map(i=>({academy:{academyCodeName:{code:String(i+1),name:'합성학교 '+i}},enrollmentPeriod:{startDate:'2020-03-01',endDate:'2024-02-29'}}))}}};
  const paths=[0,1].flatMap(i=>[`collegeGroupAnswers.${i}.academy.academyCodeName`,`collegeGroupAnswers.${i}.enrollmentPeriod.startDate`,`collegeGroupAnswers.${i}.enrollmentPeriod.endDate`]);
  const approval={after:{fields:paths.map(p=>({key:'mrs-'+mrsHash(p).slice(0,24),kind:'TEXT'}))}},preparation={adapterId:'mrs-step.v1',sectorId:'2',questions:[]},target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/1?step=2');
  const fields=mrsReadbackFields(state,target,preparation,approval),observed=mrsDraftManifest(state,target,fields);
  assert.equal(fields.length,6);assert.equal(observed.fields.find(f=>f.key===approval.after.fields[0].key).sha256,mrsHash('합성학교 0'));
  state.answer.stepResumeItemAnswerDto.collegeGroupAnswers.reverse();assert.notDeepEqual(mrsDraftManifest(state,target,fields).fields,observed.fields);
  approval.after.fields[0].key='mrs-'+'f'.repeat(24);assert.throws(()=>mrsReadbackFields(state,target,preparation,approval),/UNSUPPORTED/);
});
test('file readback keeps reference identity separate from original bytes',()=>{
  const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/1?step=2');
  const path=['additionalAttachFileGroupAnswer','resumeTranscriptFile'],key='mrs-'+mrsHash(path.join('.')).slice(0,24);
  const state={config:{item:{itemSn:143,activeStatus:'ACTIVE',questionType:'ATTACH_FILE',title:'성적증명서'}},principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'합성'}}},answer:{recruitNoticeSn:1,stepResumeItemAnswerDto:{additionalAttachFileGroupAnswer:{resumeTranscriptFile:{attachFileName:'synthetic.pdf',attachFileUid:'ref-1',attachFileSn:3}}}}};
  const prep={adapterId:'mrs-step.v1',sectorId:'2',questions:[{key,kind:'FILE_REFERENCE',label:'성적증명서',purpose:'TRANSCRIPT',size:123}]};
  const fields=mrsReadbackFields(state,target,prep,{after:{fields:[{key,kind:'FILE_REFERENCE',size:123}]}});
  const before=mrsDraftManifest(state,target,fields);assert.equal(before.fields[0].size,123);
  state.answer.stepResumeItemAnswerDto.additionalAttachFileGroupAnswer.resumeTranscriptFile.attachFileUid='wrong-ref';assert.notDeepEqual(mrsDraftManifest(state,target,fields).fields,before.fields);
});
