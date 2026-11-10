import test from 'node:test';import assert from 'node:assert/strict';
import {genericFileReconsideration,genericFileFocus} from '../src/generic-file-reconsideration.mjs';
const args=()=>({action:'needs_user_input',remainingSteps:2,attempts:[],
  completion:{mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[{elementRef:'f',approvedCandidateCount:1}]},
  observation:{pageRevision:'same',unreadReasons:[],elements:[{ref:'f',type:'file',stateSha256:'empty',valuePresent:false},{ref:'other',type:'text'}]},
  currentFields:[{elementRef:'f',fieldKey:'stable',status:'unprocessed'}]});
test('독립 첨부 재판단은 모델 후보만 좁히며 원래 전체 관찰과 승인 범위를 보존한다',()=>{
 const a=args(),next=genericFileReconsideration(a);assert.equal(next.ref,'f');assert.equal(JSON.parse(next.feedback).write_dispatched,false);
 assert.deepEqual(genericFileFocus(a.observation,next,a.currentFields).elements,[a.observation.elements[0]]);assert.equal(a.observation.elements.length,2);
 assert.equal(genericFileReconsideration({...a,attempts:[next]}),null);
 assert.equal(genericFileFocus({...a.observation,pageRevision:'changed'},next,a.currentFields).elements.length,2);
 a.observation.elements[0].valuePresent=true;assert.equal(genericFileFocus(a.observation,next,a.currentFields),a.observation);
});
test('복수 파일·불확실 상태·이전 입력 충돌·진행 중 업로드는 재판단하지 않는다',()=>{
 for(const mutate of [a=>a.completion.unresolvedFiles[0].approvedCandidateCount=2,a=>a.observation.unreadReasons.push('FRAME'),
  a=>a.completion.pendingUploads.push({}),a=>a.completion.mismatchedApproved.push({}),a=>a.currentFields[0].status='ambiguous',
  a=>a.observation.elements[0].valuePresent=true,a=>a.remainingSteps=0,a=>a.action='click']){
   const a=args();mutate(a);assert.equal(genericFileReconsideration(a),null);
 }
});
test('파일 판단 계약 갱신은 이전 판단을 보존하고 같은 빈칸에 한 번만 재판단한다',()=>{
 const a=args(),old={fieldKey:'stable',stateSha256:'empty',ref:'f'},attempts=[old],before=structuredClone(attempts);
 const next=genericFileReconsideration({...a,attempts});
 assert.equal(next.reviewVersion,'caption-shortlist-v3');assert.deepEqual(attempts,before);
 assert.equal(genericFileReconsideration({...a,attempts:[...attempts,next]}),null);
 assert.equal(genericFileReconsideration({...a,attempts:Array(8).fill(old)}),null);
 assert.equal(genericFileReconsideration({...a,attempts:Array(4).fill(next)}),null);
 a.observation.elements[0].valuePresent=true;assert.equal(genericFileReconsideration({...a,attempts}),null);
});
