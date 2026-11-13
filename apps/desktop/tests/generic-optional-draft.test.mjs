import test from 'node:test';
import assert from 'node:assert/strict';
import {genericOptionalDraftReady} from '../src/generic-save-recovery.mjs';

test('자료 매칭을 보류한 빈 선택 칸만 초안 저장에서 남겨두며 완료 상태는 바꾸지 않는다',()=>{
  const row={fieldKey:'stable',elementRef:'e1',kind:'field',required:false,status:'ambiguous'};
  const args={completion:{blocked:true,missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[],
    coverage:{overflow:false,unprocessedFields:0,existingUnverifiedFields:0,ambiguousFields:1,items:[row],wholeFormComplete:false}},
    observation:{unreadReasons:[],elements:[{ref:'e1',name:'Referral',context:'',type:'text',valuePresent:false,required:false}]},
    currentFields:[row],deferredOptional:[{fieldKey:'stable',reason:'WEB_ACTION_MATERIAL_UNCERTAIN',writeDispatched:false}]};
  const original=structuredClone(args);assert.equal(genericOptionalDraftReady(args),true);assert.deepEqual(args,original);
  const reject=change=>{const copy=structuredClone(args);change(copy);assert.equal(genericOptionalDraftReady(copy),false);};
  reject(x=>x.deferredOptional=[]);reject(x=>x.currentFields=[]);
  reject(x=>x.deferredOptional[0].writeDispatched=true);
  reject(x=>x.observation.elements[0].valuePresent=true);
  reject(x=>x.observation.elements[0].required=true);
  reject(x=>x.observation.elements[0].disabled=true);
  reject(x=>x.observation.elements[0].name='필수 개인정보 동의');
  reject(x=>x.observation.elements[0].type='file');
  reject(x=>x.observation.unreadReasons=['CROSS_ORIGIN']);
  reject(x=>x.completion.coverage.items[0].kind='file');
  reject(x=>x.completion.coverage.ambiguousFields=2);
  reject(x=>x.completion.coverage.existingUnverifiedFields=1);
  reject(x=>x.completion.coverage.unprocessedFields=1);
  reject(x=>x.completion.coverage.overflow=true);
  for(const key of ['missingRequired','mismatchedApproved','pendingUploads','remainingSourceRecords'])reject(x=>x.completion[key]=[{}]);
  reject(x=>x.completion.unresolvedFiles=[{approvedCandidateCount:1}]);
});
