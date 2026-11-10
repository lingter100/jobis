import test from 'node:test';import assert from 'node:assert/strict';
import {genericExistingChoiceReview,genericExistingChoiceFocus} from '../src/generic-existing-choice-review.mjs';
const args=()=>({action:'needs_user_input',remainingSteps:2,attempts:[],observation:{pageRevision:'page',unreadReasons:[],
 elements:[{ref:'e1',role:'radio',checked:true,valuePresent:true,stateSha256:'state',name:'졸업',context:'학력 졸업상태',disabled:false}]},
 currentFields:[{fieldKey:'field',elementRef:'e1',status:'existing_unverified'}]});
test('검증하지 않은 기존 선택은 원본 대조 대상으로만 좁히며 한 번만 판단한다',()=>{
 const a=args(),before=structuredClone(a),focus=genericExistingChoiceReview(a);
 assert.equal(JSON.parse(focus.feedback).write_dispatched,false);assert.deepEqual(a,before);
 assert.equal(genericExistingChoiceFocus(a.observation,focus,a.currentFields).elements.length,1);
 assert.equal(genericExistingChoiceReview({...a,attempts:[focus]}),null);
 assert.equal(genericExistingChoiceFocus({...a.observation,pageRevision:'changed'},focus,a.currentFields).pageRevision,'changed');
 a.observation.elements[0].checked=false;assert.equal(genericExistingChoiceFocus(a.observation,focus,a.currentFields),a.observation);
});
test('동의·미선택·확인된 값·신원 불명·중단 예산은 대조 요청을 만들지 않는다',()=>{
 for(const change of [a=>a.observation.elements[0].name='개인정보 동의',a=>a.observation.elements[0].checked=false,
  a=>a.currentFields[0].status='confirmed',a=>a.currentFields[0].status='ambiguous',a=>a.observation.elements[0].role='checkbox',
  a=>a.observation.elements[0].disabled=true,a=>a.remainingSteps=0,a=>a.observation.unreadReasons.push('FRAME'),a=>a.attempts=Array(32).fill({})]){
   const a=args();change(a);assert.equal(genericExistingChoiceReview(a),null);
 }
});
