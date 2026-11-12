import test from 'node:test';
import assert from 'node:assert/strict';
import {genericEntryReconsideration} from '../src/generic-entry-reconsideration.mjs';
const base=()=>({action:'needs_user_input',observedFields:0,receipts:[],attempts:0,remainingSteps:4,
 observation:{unreadReasons:[],elements:[{ref:'e4',tag:'button',type:'button',name:'지원하기 (새 창)',context:''},
 {ref:'e5',tag:'button',type:'button',name:'지원서 수정 (새 창)',context:''}]}});
test('양식 진입 전 관찰된 제어만 재판단에 제공하고 실행·자료 정답을 만들지 않는다',()=>{
 const args=base(),result=JSON.parse(genericEntryReconsideration(args));
 assert.deepEqual(result.observed_entry_refs,['e4','e5']);assert.equal(result.write_dispatched,false);
 for(const key of ['action','materialRef','value','authorized'])assert.equal(Object.hasOwn(result,key),false);
 assert.equal(genericEntryReconsideration({...args,attempts:1}),null);
 assert.equal(genericEntryReconsideration({...args,remainingSteps:0}),null);
});
test('입력 후·인증 양식·불확실 프레임·제출 제어의 사용자 중단은 유지한다',()=>{
 const args=base();
 for(const change of [{observedFields:1},{receipts:[{materialRef:'profile:x'}]},{receipts:[{saveRequested:true}]},{action:'click'}])
  assert.equal(genericEntryReconsideration({...args,...change}),null);
 assert.equal(genericEntryReconsideration({...args,observation:{...args.observation,unreadReasons:['CROSS_ORIGIN_FRAME']}}),null);
 for(const element of [{name:'최종 제출'},{name:'지원서 제출'},{name:'지원하기',type:'submit'},
  {name:'지원하기',disabled:true},{name:'지원서 작성',context:'개인정보 동의'}, {name:'로그인'}])
  assert.equal(genericEntryReconsideration({...args,observation:{unreadReasons:[],elements:[{tag:'button',type:'button',...element}]}}),null);
});
