import test from 'node:test';
import assert from 'node:assert/strict';
import { genericSaveRecoveryFeedback,genericForwardNeedsComparison,genericAvailableObservation } from '../src/generic-save-recovery.mjs';

test('많은 누락 진단도 항목을 버리지 않고 같은 이유끼리 묶어 모델에 전달한다',()=>{
 const fields=Array.from({length:48},(_,i)=>({fieldKey:'field'+i,elementRef:'e'+i,status:'unprocessed',required:true}));
 const completion={blocked:true,missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[],
  coverage:{overflow:false,unprocessedFields:48,ambiguousFields:0,existingUnverifiedFields:0,items:fields}};
 const observation={unreadReasons:[],elements:fields.map(f=>({ref:f.elementRef,name:'Field',required:true}))};
 const text=genericSaveRecoveryFeedback({completion,observation,currentFields:fields,currentFieldsOnly:true,attempts:0,remainingSteps:60});
 assert.ok(text&&text.length<=2000);const feedback=JSON.parse(text);
 assert.equal(feedback.issueCount,48);assert.deepEqual(feedback.issues.flatMap(g=>g.refs),fields.map(f=>f.elementRef));
 assert.equal(feedback.write_dispatched,false);assert.equal(completion.blocked,true);
});

test('다음 단계 피드백은 아직 행이 없는 필수 추가 제어와 첨부 누락도 전달한다',()=>{
 const file={fieldKey:'file',elementRef:'f',status:'unprocessed',required:true};
 const result=JSON.parse(genericSaveRecoveryFeedback({completion:{blocked:true,missingRequired:[{elementRef:'add',kind:'field'},{elementRef:'f',kind:'file'}],
  mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[{elementRef:'f',approvedCandidateCount:1}],
  coverage:{overflow:false,unprocessedFields:1,ambiguousFields:0,existingUnverifiedFields:0,items:[file]}},
  observation:{unreadReasons:[],elements:[{ref:'add',name:'전공 추가',role:'button'},{ref:'f',name:'성적증명서',type:'file'}]},
  currentFields:[file],currentFieldsOnly:true,attempts:0,remainingSteps:5}));
 assert.ok(result.issues.some(i=>i.ref==='add'&&i.issue==='required_empty'));
 assert.ok(result.issues.some(i=>i.ref==='f'&&i.issue==='approved_file_not_matched'));
});
test('작성 중 나가기만 제외하고 임시저장·다음·모달 닫기를 유지한다',()=>{
 const names=['저장 후 나가기','저장하고 나가기','Save & exit','Save and close','로그아웃','작성 중단','Sign out',
  '임시저장','Save draft','다음','닫기','Close'];
 const observation={pageRevision:'page',elements:names.map((name,i)=>({ref:String(i),tag:i===6?'a':'button',name}))};
 const available=genericAvailableObservation(observation,'progress');
 assert.deepEqual(available.elements.map(row=>row.name),names.slice(7));
 assert.equal(observation.elements.length,names.length);
});
test('거절한 같은 화면의 저장만 모델 후보에서 빼고 화면/진행 변화 후 다시 관찰한다',()=>{
 const observation={pageRevision:'page',elements:[{ref:'input',tag:'input',name:'Name'},{ref:'save',tag:'button',name:'Save draft'},
  {ref:'next',tag:'button',name:'Next'},{ref:'search',tag:'button',name:'Search school'}]};
 const recoveries=[{pageRevision:'page',progressVersion:'progress'}];
 assert.deepEqual(genericAvailableObservation(observation,'progress',recoveries).elements.map(x=>x.ref),['input','search']);
 assert.equal(observation.elements.length,4);
 assert.equal(genericAvailableObservation(observation,'changed',recoveries),observation);
 const changed={...observation,pageRevision:'changed'};assert.equal(genericAvailableObservation(changed,'progress',recoveries),changed);
});
test('승인 원문과 불일치한 미선택 옵션만 후보에서 제외하고 반대값·변경된 상태는 유지한다',()=>{
 const observation={pageRevision:'page',elements:[
  {ref:'wrong',role:'radio',name:'대상',valuePresent:false,stateSha256:'before'},
  {ref:'other',role:'radio',name:'비대상',valuePresent:true,stateSha256:'selected'},
  {ref:'text',tag:'input',name:'병과',valuePresent:false,stateSha256:'before'}]};
 const rejected=[{ref:'wrong',stateSha256:'before'},{ref:'text',stateSha256:'before'}];
 const next=genericAvailableObservation(observation,'progress',[],[],rejected);
 assert.deepEqual(next.elements.map(x=>x.ref),['other','text']);assert.equal(observation.elements.length,3);
 observation.elements[0].stateSha256='changed';assert.equal(genericAvailableObservation(observation,'progress',[],[],rejected).elements.length,3);
 observation.elements[0].stateSha256='before';observation.elements[0].valuePresent=true;
 assert.equal(genericAvailableObservation(observation,'progress',[],[],rejected).elements.length,3);
});
test('보류한 빈 선택 항목은 필수 항목 재판단을 막지 않으며 저장 차단은 유지한다',()=>{
 const optional={fieldKey:'a',elementRef:'e0',status:'ambiguous',required:false},required={fieldKey:'b',elementRef:'e1',status:'unprocessed',required:true};
 const completion={blocked:true,missingRequired:[{elementRef:'e1',kind:'field'}],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[],
  coverage:{overflow:false,ambiguousFields:1,unprocessedFields:1,existingUnverifiedFields:0,items:[optional,required]}};
 const args={completion,observation:{unreadReasons:[],elements:[{ref:'e0',name:'Optional',valuePresent:false,required:false},{ref:'e1',name:'Name',required:true}]},
  currentFields:[optional,required],attempts:0,remainingSteps:4,deferredOptional:[{fieldKey:'a',reason:'WEB_ACTION_MATERIAL_UNCERTAIN'}]};
 const result=JSON.parse(genericSaveRecoveryFeedback(args));assert.equal(result.result,'save_blocked');assert.equal(result.write_dispatched,false);
 assert.ok(result.issues.some(x=>x.ref==='e1'));assert.equal(completion.blocked,true);assert.equal(optional.status,'ambiguous');
 assert.equal(genericSaveRecoveryFeedback({...args,deferredOptional:[]}),null);
 args.observation.elements[0].valuePresent=true;assert.equal(genericSaveRecoveryFeedback(args),null);
 args.observation.elements[0].valuePresent=false;optional.required=true;assert.equal(genericSaveRecoveryFeedback(args),null);
});

test('보류 칸은 현재 빈 선택 항목만 후보에서 빼고 값·필수 상태가 바뀌면 다시 노출한다',()=>{
 const observation={pageRevision:'page',elements:[{ref:'optional',tag:'input',name:'추천인',valuePresent:false,required:false},
  {ref:'required',tag:'input',name:'학교',valuePresent:false,required:true},{ref:'existing',tag:'input',name:'기존',valuePresent:true,required:false},
  {ref:'other',tag:'input',name:'국적',valuePresent:false,required:false}]};
 const next=genericAvailableObservation(observation,'progress',[],['optional','required','existing']);
 assert.deepEqual(next.elements.map(x=>x.ref),['required','existing','other']);assert.equal(observation.elements.length,4);
 observation.elements[0].valuePresent=true;
 assert.equal(genericAvailableObservation(observation,'progress',[],['optional']).elements.length,4);
 observation.elements[0].valuePresent=false;observation.elements[0].required=true;
 assert.equal(genericAvailableObservation(observation,'progress',[],['optional']).elements.length,4);
});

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

test('이전 단계의 미처리는 진단만 전달하고 근거 없는 기존값·검색 모호성은 저장 전에 멈춘다',()=>{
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

test('현재 화면의 기존값은 원문 대조 피드백만 허용하며 이전 화면·충돌은 재시도하지 않는다',()=>{
  const field={fieldKey:'stable-field',elementRef:'new-ref',status:'existing_unverified',required:true};
  const args={completion:{blocked:true,missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[],
    coverage:{overflow:false,unprocessedFields:0,ambiguousFields:0,existingUnverifiedFields:1,items:[{...field,elementRef:'old-ref'}]}},
    observation:{unreadReasons:[],elements:[{ref:'new-ref',name:'성명',context:'기본정보'}]},currentFields:[field],attempts:0,remainingSteps:5};
  const feedback=JSON.parse(genericSaveRecoveryFeedback(args));
  assert.deepEqual(feedback.issues,[{ref:'new-ref',issue:'existing_value_requires_approved_comparison'}]);
  assert.equal(feedback.write_dispatched,false);assert.equal(Object.hasOwn(feedback,'action'),false);
  assert.equal(genericSaveRecoveryFeedback({...args,currentFields:[]}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,attempts:2}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,completion:{...args.completion,mismatchedApproved:[{elementRef:'new-ref',reason:'changed'}]}}),null);
  assert.equal(genericForwardNeedsComparison({action:'click'},{name:'다음 단계'},[field]),true);
  for(const name of ['이전','Back','학력 추가','Next school','임시저장'])assert.equal(genericForwardNeedsComparison({action:'click'},{name},[field]),false);
  const forward=JSON.parse(genericSaveRecoveryFeedback({...args,currentFieldsOnly:true}));
  assert.equal(forward.result,'next_step_blocked');assert.equal(forward.issues[0].ref,'new-ref');
});

test('다음 단계는 이전 단계의 보류 때문에 현재 입력 재판단을 막지 않고 전체 저장 검증은 유지한다',()=>{
 const current={fieldKey:'current',elementRef:'e0',status:'unprocessed',required:true};
 const old={fieldKey:'old',elementRef:'e0',status:'ambiguous',required:false};
 const args={completion:{blocked:true,missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[],
  coverage:{overflow:false,unprocessedFields:1,existingUnverifiedFields:0,ambiguousFields:1,items:[old,current]}},
  observation:{unreadReasons:[],elements:[{ref:'e0',name:'School',required:true}]},currentFields:[current],attempts:0,remainingSteps:4};
 assert.equal(genericSaveRecoveryFeedback(args),null);
 const result=JSON.parse(genericSaveRecoveryFeedback({...args,currentFieldsOnly:true}));
 assert.equal(result.result,'next_step_blocked');assert.deepEqual(result.issues,[{ref:'e0',issue:'observed_field_not_reviewed'}]);
 assert.equal(result.write_dispatched,false);assert.equal(old.status,'ambiguous');
 assert.equal(genericSaveRecoveryFeedback({...args,currentFieldsOnly:true,currentFields:[old,current]}),null);
});

test('다음 단계 피드백은 현재 미처리만 포함하고 이전 단계·비활성·자료 없는 선택 항목을 섞지 않는다',()=>{
  const visible={fieldKey:'current',elementRef:'e1',status:'unprocessed',required:false};
  const others=[{fieldKey:'previous',elementRef:'e1',status:'unprocessed'},
    {fieldKey:'prior-value',elementRef:'e2',status:'existing_unverified'},
    {fieldKey:'hidden',elementRef:'e3',status:'inactive'},
    {fieldKey:'no-material',elementRef:'e4',status:'unavailable',required:false}];
  const args={completion:{blocked:true,missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[],
    coverage:{overflow:false,unprocessedFields:2,existingUnverifiedFields:1,ambiguousFields:0,items:[visible,...others]}},
    observation:{unreadReasons:[],elements:[{ref:'e1',name:'경력',context:'현재 단계'}]},
    currentFields:[visible,others[3]],currentFieldsOnly:true,attempts:0,remainingSteps:4};
  assert.equal(genericForwardNeedsComparison({action:'click'},{name:'Next'},args.currentFields),true);
  const feedback=JSON.parse(genericSaveRecoveryFeedback(args));
  assert.equal(feedback.result,'next_step_blocked');assert.equal(feedback.write_dispatched,false);
  assert.deepEqual(feedback.issues,[{ref:'e1',issue:'observed_field_not_reviewed'}]);
  assert.equal(Object.hasOwn(feedback,'prior_step_unprocessed'),false);
  assert.equal(Object.hasOwn(feedback,'action'),false);assert.equal(Object.hasOwn(feedback,'materialRef'),false);
  assert.equal(genericForwardNeedsComparison({action:'click'},{name:'Next'},others.slice(2)),false);
  assert.equal(genericSaveRecoveryFeedback({...args,attempts:2}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,currentFields:others.slice(2)}),null);
  assert.equal(genericSaveRecoveryFeedback({...args,observation:{...args.observation,elements:[{...args.observation.elements[0],disabled:true}]}}),null);
});
