import test from 'node:test';
import assert from 'node:assert/strict';
import {genericPlanDigest} from '../src/generic-action-policy.mjs';
import {recheckSavedMrsSteps} from '../src/generic-mrs-saved-resume.mjs';

function fixture(){
 const url='https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2',binding={name:'education.0.school'},
  receipt={operationId:'save',stepSaveRequested:true,saveRequested:false,submissionAuthorized:false},field={binding,operationId:'input',materialRef:'profile:school',sourceSha256:'source'},
  expected={pageUrl:url,operationId:'input',materialRef:'profile:school',sourceSha256:'source',protocol:{binding}},
  state={adapter:'mrs-step.v1',target:{pageUrl:url,notice:'12',step:'2'},readbackConfirmed:{operationId:'save'},draft:{after:{formSha256:'a'.repeat(64),principalSha256:'b'.repeat(64),state:'draft'}},fields:{[binding.name]:field}},
  row={receipts:[receipt],session:{page:{}},journal:{protocol:{target:{notice:'12',step:'3'}},protocolSteps:{[url]:state},acknowledgedOperations:['save'],readbackExpectations:[expected]}};
 return{row,state,receipt,expected,field};
}
test('다음 단계의 미저장 화면은 유지하면서 이전 저장 단계만 새 읽기 연결에서 확인한다',async()=>{
 const {row,state}=fixture(),before=JSON.stringify(row);let reads=0;
 const result=await recheckSavedMrsSteps(row,{openReadback:()=>{},check:async()=>{},readback:async args=>{
  assert.equal(args.state,state);assert.equal(args.sourcePage,row.session.page);reads++;return{status:'verified',freshContext:true,writeRequests:0,manifest:structuredClone(state.draft.after),manifestSha256:genericPlanDigest(state.draft.after)};
 }});
 assert.equal(reads,1);assert.deepEqual([...result.operations],['input']);assert.equal(result.steps[0].receipt.operationId,'save');assert.equal(JSON.stringify(row),before);
});
test('저장 ACK·새 연결·필드 신원 중 하나라도 바뀌면 재개하지 않는다',async()=>{
 for(const change of ['ack','field','fresh','manifest','contents']){
  const {row,state,field}=fixture();if(change==='ack')row.journal.acknowledgedOperations=[];if(change==='field')field.sourceSha256='wrong';
  await assert.rejects(recheckSavedMrsSteps(row,{openReadback:()=>{},check:async()=>{},readback:async()=>({status:'verified',freshContext:change!=='fresh',writeRequests:0,
   manifest:change==='contents'?{...state.draft.after,formSha256:'c'.repeat(64)}:structuredClone(state.draft.after),
   manifestSha256:change==='manifest'?'wrong':genericPlanDigest(state.draft.after)})}),/SAVED_STEP_CHANGED/);
 }
});
