import test from 'node:test';
import assert from 'node:assert/strict';
import {genericStageReconsideration,genericStageObservation} from '../src/generic-stage-recovery.mjs';

const observation={pageRevision:'page',unreadReasons:[],elements:[
 {ref:'save',tag:'button',type:'button',name:'임시저장'},
 {ref:'next',tag:'button',type:'button',name:'다음'},
 {ref:'education',tag:'button',type:'button',name:'학력 및 경력'},
 {ref:'name',tag:'input',type:'text',name:'이름'}]};
test('다음 단계가 보이면 저장/완료 제안을 한 번만 재판단하고 입력·선택·업로드를 만들지 않는다',()=>{
 const args={action:'click',chosen:observation.elements[0],observation,remainingSteps:4};
 const feedback=JSON.parse(genericStageReconsideration(args));
 assert.equal(feedback.result,'additional_form_stage_observed');assert.equal(feedback.write_dispatched,false);
 const attempts=[{pageRevision:'page'}];
 assert.equal(genericStageReconsideration({...args,attempts}),null);
 assert.deepEqual(genericStageObservation(observation,attempts).elements.map(x=>x.ref),['next','education','name']);
 assert.equal(observation.elements.length,4);
 assert.equal(genericStageObservation({...observation,pageRevision:'changed'},attempts).elements.length,4);
 assert.ok(genericStageReconsideration({...args,action:'done'}));
 for(const action of ['fill','upload','needs_user_input'])assert.equal(genericStageReconsideration({...args,action}),null);
});
test('최종 단계·비활성·중복 전진·실제 submit·읽지 못한 화면에서는 저장 후보를 임의 제거하지 않는다',()=>{
 for(const next of [[],[{...observation.elements[1],disabled:true}],[{...observation.elements[1],type:'submit'}],
  [observation.elements[1],{...observation.elements[1],ref:'next2'}]]){
  const current={...observation,elements:[observation.elements[0],...next]};
  assert.equal(genericStageReconsideration({action:'done',observation:current,remainingSteps:4}),null);
  assert.equal(genericStageObservation(current,[{pageRevision:'page'}]),current);
 }
 assert.equal(genericStageReconsideration({action:'done',observation:{...observation,unreadReasons:['FRAME']},remainingSteps:4}),null);
 assert.equal(genericStageReconsideration({action:'done',observation,remainingSteps:0}),null);
});
