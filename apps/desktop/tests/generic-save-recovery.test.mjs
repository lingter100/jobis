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
