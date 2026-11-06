import test from 'node:test';
import assert from 'node:assert/strict';
import { actionHistory, executionState, normalizeModelObservation } from '../src/generic-action-observation.mjs';

test('원문·파일명·해시는 관찰/실행 이력에 넣지 않고 회사·직무·자료 용도는 보존한다',()=>{
  const result=normalizeModelObservation({goal:'승인 자료 입력',target:{company:'합성회사',position:'개발'},
    materials:[{material_ref:'r0',kind:'file',label:'성적증명서',purpose:'TRANSCRIPT',name:'private-file.pdf',path:'private-path'}],
    history:[actionHistory({action:'fill',label:'전공',value:'private-original',verified:true})],
    elements:[{ref:'e0',tag:'input',name:'전공',value:'private-original',stateSha256:'private-hash'}]});
  assert.equal(JSON.stringify(result).includes('private-'),false);
  assert.equal(result.target.company,'합성회사');assert.equal(result.materials[0].purpose,'transcript');
  assert.equal(result.elements[0].value_present,true);assert.equal(result.elements[0].required,null);
  assert.equal(JSON.parse(actionHistory({action:'fill',verified:true,alreadyMatched:true},{role:'combobox',name:'학교'})).result,'query_verified_selection_pending');
});

test('페이지 문구나 saveRequested만으로 저장·재조회 성공을 만들지 않는다',()=>{
  assert.deepEqual(executionState(),{saveStatus:'not_requested',readbackStatus:'not_checked'});
  assert.deepEqual(executionState({saveRequested:true,readback:{status:'verified'}}),{saveStatus:'requested',readbackStatus:'not_checked'});
  assert.deepEqual(executionState({saveAcknowledged:true,readback:{schemaVersion:'generic-readback.v1',status:'partial',freshContext:true,writeRequests:0}}),{saveStatus:'acknowledged',readbackStatus:'partial'});
  assert.deepEqual(executionState({saveAcknowledged:true,readback:{schemaVersion:'generic-readback.v1',status:'verified',freshContext:true,writeRequests:1}}),{saveStatus:'acknowledged',readbackStatus:'not_checked'});
});
