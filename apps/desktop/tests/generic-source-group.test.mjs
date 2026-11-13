import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {captureGenericSourceGroup,sourceGroupOrder,validateGenericSourceAllocation,sourceGroupCompletion} from '../src/generic-source-group.mjs';
import {genericSaveRecoveryFeedback} from '../src/generic-save-recovery.mjs';
import {genericPlanDigest,genericDigest} from '../src/generic-action-policy.mjs';
import {modelElements} from '../src/generic-action-observation.mjs';
import {AgentClient} from '../src/agent-client.mjs';
import {genericActionTransport} from '../src/generic-action-runner.mjs';

test('원본 묶음은 현재 카드 구조와 명시 안내만 읽고 기존 원문·미확인 안내를 자유순서로 바꾸지 않는다',{timeout:15000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const page=await browser.newPage(),coverage=createGenericCoverage();let snapshot;
 try{
  await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:'<p id="rules">가장 최근 순으로 작성하세요.</p><main><form><div><fieldset><legend>Education 1</legend><label>School<input value="private existing school"></label><label>Start<input></label><label>Degree<select><option value="">Choose</option><option value="bsc" selected>Bachelor</option></select></label></fieldset></div><button type="button">Add education</button></form></main>'}));
  await page.goto('https://example.com/form');
  const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
  snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,1);
  const target=[...snapshot.targets.values()].find(row=>row.meta.name==='School'),group=await captureGenericSourceGroup(snapshot,coverage,target);
  assert.equal(group.repeatEvidence.kind,'explicit_add_control');assert.equal(group.fieldRefs.length,3);
  assert.equal(group.instructionCoverage.complete,true);assert.equal(group.orderConstraint.mode,'explicit_ordered');
  assert.equal(JSON.stringify(group).includes('private existing school'),false);
  // 배정 단계는 새 원문을 보내지 않고 먼저 중앙에 묶인 동일 관찰의 타입별 증거를 재사용한다.
  const wire=modelElements(snapshot.observation),bound=wire.filter(field=>group.fieldRefs.includes(field.ref));
  assert.equal(bound.find(field=>field.name==='School').stateSha256,genericDigest('private existing school'));
  assert.equal(bound.find(field=>field.name==='School').valuePresent,true);
  assert.equal(bound.find(field=>field.name==='Start').valuePresent,false);
  const degree=bound.find(field=>field.name==='Degree');
  assert.equal(degree.stateSha256,genericDigest({value:'bsc',index:1,labels:['Bachelor']}));
  assert.deepEqual(degree.selected,['Bachelor']);assert.deepEqual(degree.options,['Choose','Bachelor']);
  assert.equal(JSON.stringify(wire).includes('private existing school'),false);assert.equal(bound.some(field=>Object.hasOwn(field,'value')),false);
  await page.evaluate(()=>{const parent=document.querySelector('fieldset').parentElement,first=parent.firstElementChild;
    for(let index=0;index<3;index++){const card=index?first.cloneNode(true):first;if(index)parent.append(card);
      card.querySelector('input').value='';const list=document.createElement('div');list.setAttribute('role','listbox');list.hidden=true;
      list.innerHTML='<div role="option">hidden school candidate '+index+'</div>';card.querySelector('label').append(list);}
    document.querySelector('button').hidden=true;});
  await snapshot.close();snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,2);
  const schools=[...snapshot.targets.values()].filter(row=>row.meta.name==='School');assert.equal(schools.length,3);
  const lastGroup=await captureGenericSourceGroup(snapshot,coverage,schools[2]);
  assert.equal(lastGroup.repeatEvidence.kind,'sibling_structure');assert.equal(lastGroup.repeatEvidence.addControlRef,undefined);
  assert.equal(JSON.stringify(lastGroup).includes('hidden school candidate'),false);
  assert.equal(sourceGroupOrder(['Any order is allowed']).mode,'explicit_equivalent');
  assert.equal(sourceGroupOrder(['입력하세요']).mode,'unknown');
  assert.equal(sourceGroupOrder(['순서 무관. 최신순으로 작성']).mode,'unknown');
  // 많은 짧은 라벨 때문에 뒤쪽의 실제 순서 안내를 잘라서는 안 된다.
  await page.locator('#rules').evaluate(node=>{node.innerHTML=Array.from({length:80},(_,i)=>'<span>label '+i+'</span>').join('')+'<p>가장 최근 순으로 작성하세요.</p>';});
  const many=await captureGenericSourceGroup(snapshot,coverage,schools[2]);
  assert.equal(many.instructionCoverage.complete,true);assert.equal(many.orderConstraint.mode,'explicit_ordered');
  assert.ok(many.instructions.join('\n').includes('label 79'));assert.ok(many.instructions.length<=64);
  await page.locator('#rules').evaluate(node=>node.textContent='지침 '.repeat(3000));await snapshot.close();
  snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,3);
  const tooLong=await captureGenericSourceGroup(snapshot,coverage,[...snapshot.targets.values()].find(row=>row.meta.name==='School'));
  assert.equal(tooLong.instructionCoverage.complete,false);assert.ok(tooLong.instructionCoverage.reasons.includes('INSTRUCTION_LIMIT'));
 }finally{await snapshot?.close();await coverage.close();await browser.close();}
});

test('빈 반복 카드를 먼저 선택해도 다른 기존 카드는 같은 관찰의 원문 없는 참조로 보존한다',{timeout:15000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const page=await browser.newPage(),coverage=createGenericCoverage();let snapshot;
 try{
  const card=(name,major)=>`<fieldset><legend>Education</legend><label>School<input value="${name}"></label><label>Major<input value="${major}"></label></fieldset>`;
  await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:
   '<form><fieldset><legend>Basic</legend><label>Email<input value="cpu@example.test"></label><label>Phone<input></label></fieldset><section>'+card('private school A','private major A')+card('private school B','private major B')+card('','')+'</section></form>'}));
  await page.goto('https://example.com/form');
  const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
  snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,1);
  const schools=[...snapshot.targets.values()].filter(row=>row.meta.name==='School');
  const group=await captureGenericSourceGroup(snapshot,coverage,schools[2]);
  assert.equal(group.otherOccupiedGroups.length,2);
  assert.deepEqual(group.otherOccupiedGroups.map(row=>row.sourceScopeKey),schools.slice(0,2).map(row=>coverage.scope(snapshot,row.element.ref)));
  assert.equal(new Set([...group.fieldRefs,...group.otherOccupiedGroups.flatMap(row=>row.fieldRefs)]).size,6);
  const wire=modelElements(snapshot.observation),serialized=JSON.stringify(group);
  assert.equal(serialized.includes('private'),false);assert.equal(serialized.includes('cpu@example.test'),false);
  for(const row of group.otherOccupiedGroups){
   assert.deepEqual(Object.keys(row).sort(),['fieldRefs','sourceScopeKey']);
   assert.ok(row.fieldRefs.every(ref=>wire.some(field=>field.ref===ref&&field.valuePresent===true)));
  }
  assert.equal(group.instructionCoverage.complete,true);
  // 중복·불명확한 소유권은 빈 카드의 자유 배정으로 바꾸지 않는다.
  const uncertain={...coverage,identityAmbiguous:(_snapshot,ref)=>ref===schools[0].element.ref};
  await assert.rejects(captureGenericSourceGroup(snapshot,uncertain,schools[2]),/FIELD_SCOPE_UNCONFIRMED/);
 }finally{await snapshot?.close();await coverage.close();await browser.close();}
});

test('표시순서 정책도 제약·관찰·기존 원본 배정을 넘지 못하며 모호한 결과는 입력권이 아니다',()=>{
 const program={id:'p',expiresAt:new Date(Date.now()+60000).toISOString(),materialScopeHash:'a'.repeat(64),
  sourceAllocationPolicy:{defaultOrder:'approved_display_order',constraintsFirst:true,sourceRecordOrder:['r']}};
 const request={sequence:1,siteSessionId:'s'},group={sourceScopeKey:'g',instructionCoverage:{complete:true,reasons:[]},orderConstraint:{mode:'unknown'}};
 const params={program,request,group,approvedMaterials:[{kind:'profile',sourceRecordRef:'r'}]};
 const response={contractVersion:'source-record-allocation.v1',status:'allocated',programId:'p',sequence:1,siteSessionId:'s',sourceScopeKey:'g',
  allocationId:'id',sourceRecordRef:'r',groupObservationSha256:genericPlanDigest(group),materialScopeHash:program.materialScopeHash,
  eligibleSourceRecordRefs:['r'],
  expiresAt:program.expiresAt,selectionMode:'approved_display_order',constraintStatus:'none_confirmed',inputAuthorized:false,submissionAuthorized:false};
 assert.equal(validateGenericSourceAllocation(response,params).sourceRecordRef,'r');
 assert.throws(()=>validateGenericSourceAllocation(response,{...params,bindings:{other:{sourceRecordRef:'r'}}}),/ALREADY_ASSIGNED/);
 assert.throws(()=>validateGenericSourceAllocation({...response,constraintStatus:'uncertain'},params),/ORDER_UNCONFIRMED/);
 assert.throws(()=>validateGenericSourceAllocation({...response,inputAuthorized:true},params),/ALLOCATION_CHANGED/);
 const ordered={...group,orderConstraint:{mode:'explicit_ordered'}};
 assert.throws(()=>validateGenericSourceAllocation({...response,groupObservationSha256:genericPlanDigest(ordered)},{...params,group:ordered}),/ORDER_UNCONFIRMED/);
 const incomplete={...group,instructionCoverage:{complete:false,reasons:['INSTRUCTION_LIMIT']}};
 assert.throws(()=>validateGenericSourceAllocation({...response,groupObservationSha256:genericPlanDigest(incomplete)},{...params,group:incomplete}),/INSTRUCTIONS_UNCONFIRMED/);
 assert.throws(()=>validateGenericSourceAllocation({...response,selectionMode:'stable_equivalent'},params),/ORDER_UNCONFIRMED/);
 assert.throws(()=>validateGenericSourceAllocation({...response,sourceRecordRef:null},params),/SOURCE_RECORD_CHANGED/);
 const materials=['r0','r1','unrelated'].map((sourceRecordRef,index)=>({kind:'profile',sourceRecordRef,sourceGroupAlias:'g'+index}));
 const journal={sourceAllocations:{card:{allocationId:'a',sourceRecordRef:'r0',eligibleSourceRecordRefs:['r0','r1']}},
  sourceBindings:{card:{sourceRecordRef:'r0'}}};
 const completion=sourceGroupCompletion({blocked:false,missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[]},journal,materials);
 assert.equal(completion.blocked,true);assert.deepEqual(completion.remainingSourceRecords.map(row=>row.sourceRecordRef),['r1']);
 const args={completion,observation:{unreadReasons:[],elements:[]},attempts:0,remainingSteps:2};
 const feedback=genericSaveRecoveryFeedback(args);assert.deepEqual(JSON.parse(feedback).compatible_records_unconfirmed,[{record:'g1',status:'unassigned'}]);
 assert.equal(feedback.includes('r1'),false);assert.equal(JSON.parse(feedback).write_dispatched,false);
 assert.equal(genericSaveRecoveryFeedback({...args,attempts:2}),null);
 journal.sourceBindings.second={sourceRecordRef:'r1'};
 assert.deepEqual(sourceGroupCompletion({blocked:false},journal,materials).remainingSourceRecords,[]);
});

test('실제 PC 클라이언트의 원본 묶음 요청도 기존 기기 인증과 별도 단계로 전송한다',async()=>{
 const device={deviceId:'11111111-1111-4111-8111-111111111111',ownerId:'7',credential:'cpu-only'},job={id:'22222222-2222-4222-8222-222222222222',leaseToken:'a'.repeat(64)};
 let count=0;const client=new AgentClient('https://k15b103.p.ssafy.io:28443',async(url,options)=>{count++;
  assert.ok(url.endsWith('/actions/allocate-source'));assert.equal(options.headers.Authorization,'Bearer cpu-only');
  const body=JSON.parse(options.body);assert.equal(body.leaseToken,job.leaseToken);assert.equal(body.expectedOwnerId,'7');
  return new Response('{"status":"not_applicable"}',{headers:{'content-type':'application/json'}});});
 assert.equal((await genericActionTransport(client).allocateSource(device,job,{sourceScopeKey:'b'.repeat(64)})).status,'not_applicable');assert.equal(count,1);
});
