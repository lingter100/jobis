import test from 'node:test';
import assert from 'node:assert/strict';
import { genericSaveRecoveryFeedback } from '../src/generic-save-recovery.mjs';

test('실제 빈칸 피드백만 허용하며 충돌·동의·업로드·불명확한 파일은 재판단하지 않는다',()=>{
  const observation={unreadReasons:[],elements:[{ref:'e0',name:'Email',context:'Profile'}]};
  const completion={blocked:true,missingRequired:[{elementRef:'e0',kind:'field'}],
    mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[]};
  const args={observation,completion,attempts:0,remainingSteps:3};
  const feedback=JSON.parse(genericSaveRecoveryFeedback(args));
  assert.deepEqual(feedback.issues,[{ref:'e0',issue:'required_empty'}]);assert.equal(feedback.write_dispatched,false);
  assert.equal(Object.hasOwn(feedback,'action'),false);assert.equal(Object.hasOwn(feedback,'materialRef'),false);
  assert.equal(genericSaveRecoveryFeedback({...args,attempts:2}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,remainingSteps:0}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,completion:{...completion,mismatchedApproved:[{elementRef:'e0'}]}}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,completion:{...completion,pendingUploads:[{elementRef:'e0'}]}}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,observation:{...observation,unreadReasons:['CROSS_ORIGIN']}}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,observation:{...observation,elements:[{ref:'e0',name:'필수 개인정보 동의',context:''}]}}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,completion:{...completion,missingRequired:[{elementRef:'e0',kind:'file'}]}}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,completion:{...completion,blocked:false}}),null);
});

test('이전 단계의 미처리는 진단만 전달하고 기존값·검색 모호성은 저장 전에 멈춘다',()=>{
  const field={fieldKey:'a',elementRef:'e0',status:'unprocessed',required:false};
  const coverage={overflow:false,unprocessedFields:1,ambiguousFields:0,existingUnverifiedFields:0,items:[field]};
  const args={completion:{blocked:true,missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[],coverage},
    observation:{unreadReasons:[],elements:[{ref:'e0',name:'School',context:'Education'}]},attempts:0,remainingSteps:5,currentFields:[field]};
  assert.deepEqual(JSON.parse(genericSaveRecoveryFeedback(args)).issues,[{ref:'e0',issue:'observed_field_not_reviewed'}]);
  const previous=JSON.parse(genericSaveRecoveryFeedback({...args,currentFields:[]}));
  assert.equal(previous.prior_step_unprocessed,1);assert.deepEqual(previous.issues,[]);assert.equal(Object.hasOwn(previous,'action'),false);
  for(const changed of [{ambiguousFields:1},{existingUnverifiedFields:1},{overflow:true}])
    assert.equal(genericSaveRecoveryFeedback({...args,completion:{...args.completion,coverage:{...coverage,...changed}}}),null);
});
