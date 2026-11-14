import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {genericReadbackExpectation,verifyGenericReadback} from '../src/generic-action-readback.mjs';
import {readGenericMrsExpectations,verifyGenericMrsStepReadback} from '../src/generic-mrs-readback.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';
import {createGenericPausedSessions} from '../src/generic-paused-session.mjs';
import {buildMrsPreservedInputCheckpoint,mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {mrsBasicCatalog} from '../src/mrs-basic-fields.mjs';
import {describeMrsBasicElement,fillMrsBasicTarget} from '../src/mrs-basic-dom.mjs';

test('항목 id가 없는 실제형 기간 영역의 보조 버튼만 제외하고 저장 binding을 보존한다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();await page.setContent('<div id="10"><div><input placeholder="입대일"><input placeholder="제대일"><div><button id="inside">18 개월</button></div></div><input name="role"><button id="outside">24 개월</button></div>');
  const specs=[0,1].map(part=>({mode:'date',sn:20,part,placeholder:['입대일','제대일'][part],scopes:[{sn:10,title:'병역'},{sn:20,title:'복무기간'}]}));
  const result=await page.locator('#inside').evaluate(describeMrsBasicElement,specs);
  assert.equal(result.length,2);assert.ok(result.every(row=>row.dom.auxiliary));
  assert.deepEqual(result.map(row=>row.basic),specs);
  assert.deepEqual(await page.locator('#outside').evaluate(describeMrsBasicElement,specs),[]);
  await page.locator('input').nth(1).evaluate(e=>e.placeholder='다른 날짜');
  assert.deepEqual(await page.locator('#inside').evaluate(describeMrsBasicElement,specs),[]);
 }finally{await browser.close();}
});

test('만원 숫자 입력의 화면 쉼표를 대조하고 잘못된 그룹을 같게 보지 않는다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage(),name='employmentInformationGroupAnswers.hopeSalaryAnswer.hopeSalary';
  await page.setContent(`<div id="10"><input name="${name}" oninput="this.value=Number(this.value.replaceAll(',','')).toLocaleString('en-US')"></div>`);
  const spec={name,path:name.split('.'),mode:'number',label:'희망연봉',scopes:[{sn:10,title:'희망연봉'}]};
  const handle=await page.locator('input').elementHandle(),target={handle,protocolBinding:{basic:spec}};
  await fillMrsBasicTarget(target,'3500',async()=>{});
  assert.equal(await page.locator('input').inputValue(),'3,500');
  assert.equal((await handle.evaluate(describeMrsBasicElement,spec)).value,'3500');
  await handle.evaluate(e=>e.value='35,00');assert.equal((await handle.evaluate(describeMrsBasicElement,spec)).value,'35,00');
  await assert.rejects(()=>fillMrsBasicTarget(target,'3500',async()=>{}),/FIELD_CHANGED/);
 }finally{await browser.close();}
});

test('MRS 완료 항목을 재입력 없이 중단 화면에서 대조하고 변경된 값은 거절한다',{timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,pauses,policy;
 try{
  const page=await browser.newPage(),journal={siteSessionId:'session',actions:{},receipts:[],acknowledgedOperations:[],readbackExpectations:[]},coverage=createGenericCoverage();
  const headers={'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization'};
  let writes=0,inputs=0;
  await page.route('**/*',route=>{const request=route.request();if(!['GET','OPTIONS'].includes(request.method())){writes++;return route.abort();}
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(request.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:request.url().includes('/resume/item?')?config:initial,headers});
   return route.fulfill({contentType:'text/html',body:html});});
  await page.goto(target.pageUrl);await page.evaluate(()=>{localStorage.setItem('nmrs-access-token','synthetic');window.testWrites=0;document.addEventListener('input',()=>window.testWrites++);});
  const protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
  const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'1',deviceId:'device',expiresAt},job={id:'job',ownerId:'1',deviceId:'device',state:'needs_review'};
  const program={id:'program',origin:'https://wins21.recruiter.co.kr',expiresAt,materialScopeHash:'a'.repeat(64)};
  const context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:program.origin,assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:program.origin,readOrigins:protocol.readOrigins,
   assertPublicUrl:async()=>{},assertCurrent:async()=>{},authorize:async plan=>({leaseId:'test-lease',requestSha256:genericPlanDigest(plan),expiresAt,requests:[]})});
  const knownMaterials=new Map();let sequence=0;
  for(const [name,action,text] of [['생년월일','fill','2000-02-29'],['남','check','남'],['지원경로','select','기타경로']]){
   snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,++sequence);
   const t=[...snapshot.targets.values()].find(t=>t.meta.name===name),material={kind:'profile',ownerId:'1',jobId:'job',approved:true,materialRef:name,revision:'1',sha256:genericHash(text),text};
   const receipt=await executeGenericAction({page,snapshot,action:{action,element_ref:t.element.ref},checkAction:policy.checkAction,resolveMaterial:async()=>material,
    journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
   knownMaterials.set(name,material);journal.receipts.push(receipt);journal.acknowledgedOperations.push(receipt.operationId);
   journal.actions[receipt.operationId]={status:'completed',receipt};
   const expected=await genericReadbackExpectation(snapshot,receipt,material);expected.fieldKey=coverage.field(snapshot,receipt.elementRef).fieldKey;
   journal.readbackExpectations.push(expected);await coverage.receipt(snapshot,receipt);await protocol.record(snapshot,receipt,material);await snapshot.close();snapshot=null;
  }
  inputs=await page.evaluate(()=>window.testWrites);
  pauses=createGenericPausedSessions({store:{write:async()=>{}}});
  await pauses.retain({job,device,program,journal,sequence,receipts:journal.receipts,session:{page,close:async()=>{}},coverage,protocol,knownMaterials});
  const proof=(await pauses.inspect({device,job,assertOwner:async()=>{}})).proof;
  assert.equal(proof.verifiedOperations.length,3);assert.equal(journal.pause.retainedFieldChecks.length,3);
  assert.equal(await page.evaluate(()=>window.testWrites),inputs);assert.equal(writes,0);
  snapshot=await captureGenericActionPage(page,context);
  assert.equal(snapshot.observation.elements.some(e=>['생년월일','남','지원경로'].includes(e.name)),false);
  await snapshot.close();snapshot=null;
  await page.locator('#birthday').fill('2001.03.01');
  await assert.rejects(pauses.inspect({device,job,assertOwner:async()=>{}}),/BASELINE_VALUE_CHANGED/);
  assert.equal(writes,0);
 }finally{await snapshot?.close();await pauses?.close();await policy?.close();await browser.close();}
});

const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1');
const item=(id,title,type,extra={})=>({itemSn:id,sn:id+1000,title,questionType:type,activeStatus:'ACTIVE',...extra});
const choice=(id,title,type,options,placeholder='')=>item(id,title,'SINGLE_SELECT',{singleSelectQuestion:{questionSelectType:type,placeholder,
 contentList:options.map(([label,value])=>({label,value,activeStatus:'ACTIVE'}))}});
const config={item:{itemSn:1,sn:9000,title:'기본정보',childrenItemList:[
 item(103,'생년월일','DATE',{dateQuestion:{questionDateType:'SINGLE',questionDateFormat:'YEAR_MONTH_DAY',contentList:[{sortOrder:0,placeholder:'YYYY.MM.DD'}]}}),
 choice(102,'성별','RADIO',[['남','M'],['여','F']]),
 choice(114,'지원경로','DROP_DOWN',[['기타경로','31'],['채용사이트','32']],'경로 선택'),
 item(1026,'복무기간','DATE',{dateQuestion:{questionDateType:'PERIOD',questionDateFormat:'YEAR_MONTH',contentList:[{sortOrder:0,placeholder:'입대일'},{sortOrder:1,placeholder:'제대일'}]}}),
 choice(1025,'병역구분','TAB',[['비대상','00'],['군필','01']]),
]}};
const initial={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'preserved',email:'synthetic@example.invalid',birthday:null,gender:null},
 applySectorGroupAnswers:{applyChannelCodeSn:null},militaryGroupAnswers:{militaryItemAnswer:{militaryTypeCode:null,militaryPeriod:{startDate:null,endDate:null}}}}};
test('긴급연락처 저장 뒤 빈 부모 객체만 정규화하며 다른 신원 변경은 검출한다',()=>{
 const answer=structuredClone(initial),principal=structuredClone(initial);
 answer.stepResumeItemAnswerDto.basicInfoGroupAnswers.emergencyContact={emergencyPhoneNumber:'01000000000'};
 principal.stepResumeItemAnswerDto.basicInfoGroupAnswers.emergencyContact=null;
 const fields=[{key:'emergency',kind:'TEXT',basic:{mode:'text'},path:['basicInfoGroupAnswers','emergencyContact','emergencyPhoneNumber']}];
 const before=mrsDraftManifest({answer,config,principal},target,fields);
 const after=mrsDraftManifest({answer,config,principal:answer},target,fields);
 assert.deepEqual(after,before);
 const changed=structuredClone(answer);changed.stepResumeItemAnswerDto.basicInfoGroupAnswers.email='other@example.invalid';
 assert.notEqual(mrsDraftManifest({answer,config,principal:changed},target,fields).principalSha256,before.principalSha256);
 changed.stepResumeItemAnswerDto.basicInfoGroupAnswers.email=principal.stepResumeItemAnswerDto.basicInfoGroupAnswers.email;
 changed.stepResumeItemAnswerDto.basicInfoGroupAnswers.emergencyContact.relationship='other';
 assert.notEqual(mrsDraftManifest({answer,config,principal:changed},target,fields).principalSha256,before.principalSha256);
});
test('중단 기본정보 체크포인트는 미확인 화면 기본값을 저장하지 않고 승인 원문만 보존한다',()=>{
 const before={answer:structuredClone(initial),principal:structuredClone(initial),config},captured=structuredClone(initial);
 captured.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday='2000-02-29T09:00';
 captured.stepResumeItemAnswerDto.basicInfoGroupAnswers.gender='F';
 captured.stepResumeItemAnswerDto.militaryGroupAnswers.militaryItemAnswer.militaryTypeCode='00';
 const basic=mrsBasicCatalog(config).find(f=>f.label==='생년월일'),text='2000-02-29';
 const snapshot={targets:new Map([[basic.name,{field:{kind:'TEXT',label:basic.label},meta:{platformBinding:{platform:'mrs2',name:basic.name}},mrsBasic:basic,state:{value:text}}]])};
 const receipts=[{fieldRef:basic.name,inputVerified:true,persisted:false,submissionAuthorized:false,sha256:genericHash(text)}];
 const plan=buildMrsPreservedInputCheckpoint({target,before,body:Buffer.from(JSON.stringify(captured)),snapshot,receipts});
 const actual=JSON.parse(plan.private.body).stepResumeItemAnswerDto;
 assert.equal(actual.basicInfoGroupAnswers.birthday,'2000-02-29T09:00');
 assert.equal(actual.basicInfoGroupAnswers.gender,null);assert.equal(actual.militaryGroupAnswers.militaryItemAnswer.militaryTypeCode,null);
 assert.deepEqual(before.answer,initial);assert.equal(plan.after.fields.length,1);
 captured.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday='2001-02-28T09:00';
 assert.throws(()=>buildMrsPreservedInputCheckpoint({target,before,body:Buffer.from(JSON.stringify(captured)),snapshot,receipts}),/INPUT_NOT_READY/);
});
const html=`<meta charset="utf-8"><div id="9000"><input name="basicInfoGroupAnswers.name" value="preserved" readonly>
<input id="birthday" placeholder="YYYY.MM.DD"><label>남<input type="radio" name="basicInfoGroupAnswers.gender" value="M"></label><label>여<input type="radio" name="basicInfoGroupAnswers.gender" value="F"></label>
<button id="channel" type="button" onclick="choose()">경로 선택</button><div id="2026"><input id="start" placeholder="입대일"><input id="end" placeholder="제대일"><button type="button" aria-required="true">18 개월</button><button type="button" aria-required="true">21 개월</button></div><button type="button">24 개월</button>
<div><li><button type="button" class="ats-b1-bold" onclick="military(this)">비대상</button></li><li><button type="button" onclick="military(this)">군필</button></li></div>
</div><button type="button" onclick="save()">임시저장</button><script>
function choose(){const d=document.createElement('div');d.id='dropdown-body';for(const s of ['기타경로','채용사이트']){const b=document.createElement('button');b.textContent=s;b.onclick=()=>{document.querySelector('#channel').textContent=s;d.remove()};d.append(b)}document.body.append(d)}
function military(b){for(const e of b.parentElement.parentElement.querySelectorAll('button'))e.classList.remove('ats-b1-bold');b.classList.add('ats-b1-bold')}
async function save(){const p=${JSON.stringify(initial)},d=p.stepResumeItemAnswerDto;d.basicInfoGroupAnswers.birthday=document.querySelector('#birthday').value.replaceAll('.','-')+'T09:00';d.basicInfoGroupAnswers.gender=document.querySelector('input[type=radio]:checked').value;
d.applySectorGroupAnswers.applyChannelCodeSn=document.querySelector('#channel').textContent==='기타경로'?31:32;
d.militaryGroupAnswers.militaryItemAnswer.militaryPeriod.startDate=document.querySelector('#start').value.replaceAll('.','-')+'-01T09:00';
d.militaryGroupAnswers.militaryItemAnswer.militaryTypeCode=document.querySelector('li>button.ats-b1-bold').textContent==='군필'?'01':'00';
await fetch('${target.saveUrl}',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)})}
</script>`;

for(const boundary of ['임시저장','다음'])test('공통 실행기의 MRS 날짜·선택 저장 대조: '+boundary,{timeout:45000},async()=>{
 const browser=await chromium.launch({headless:true});let policy,snapshot;
 try{
  const page=await browser.newPage(),events=[],store={},journal={},coverage=createGenericCoverage();let saved=structuredClone(initial),writes=0,protocol,activePlan;
  const headers={'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,PUT,POST,OPTIONS'};
  // 테스트의 모든 HTTP는 메모리 응답이다. 실제 MRS 서버로 합성 원문이나 인증값을 보내지 않는다.
  await page.route('**/*',async route=>{const r=route.request();if(r.method()==='OPTIONS')return route.fulfill({status:204,headers});if(r.method()==='PUT'){
    const proof=await protocol.verifyRequest({request:r,plan:activePlan,evidence:{mrs:true,mrsDraft:true}});assert.equal(proof.proof.protocol.adapter,'mrs-step.v1');events.push('verified_body');
    writes++;saved=JSON.parse(r.postData());events.push('saved');return route.fulfill({json:{},headers});}
   if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:saved,headers});
   return route.fulfill({contentType:'text/html',body:html.replace('>임시저장</button>','>'+boundary+'</button>')});});
  await page.goto(target.pageUrl);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  protocol=await createGenericMrsProtocol({page,journal,persist:async stage=>events.push(stage),assertCurrent:async()=>{}});
  const context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:'https://wins21.recruiter.co.kr',assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,readOrigins:protocol.readOrigins,
   assertPublicUrl:async()=>{},assertCurrent:async()=>{},verifyRequest:protocol.verifyRequest,dispatchAuthorized:protocol.dispatchAuthorized,
   authorize:async plan=>{activePlan=plan;return {leaseId:'lease',requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+55000).toISOString(),requests:[]};},
   authorizeRequest:async ({leaseId,request,proof})=>{assert.equal(proof.protocol.adapter,'mrs-step.v1');events.push('authorized');
    return {...request,leaseId,proofSha256:proof.proofSha256,count:1,maxBytes:request.sizeBytes,expiresAt:new Date(Date.now()+10000).toISOString()};}});
  const expect=[];let lastReceipt;
  for(const [sequence,[name,action,text]] of [['생년월일','fill','2000-02-29'],['남','check','남'],['지원경로','select','기타경로'],['입대일','fill','2020-02-29'],['군필','check','군필'],[boundary,'click',null]].entries()){
   snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,sequence+1);
   assert.equal(snapshot.observation.elements.some(e=>['18 개월','21 개월'].includes(e.name)),false);
   assert.equal(snapshot.observation.elements.some(e=>e.name==='24 개월'),true);
   const targets=[...snapshot.targets.values()].filter(t=>t.meta.name===name);assert.equal(targets.length,1,name);const t=targets[0];
   assert.equal(protocol.requiredAction(t),name==='지원경로'?'select':null);
   const material=text===null?null:{kind:'profile',ownerId:'1',jobId:'job',approved:true,materialRef:name,revision:'1',sha256:genericHash(text),text};
   const receipt=await executeGenericAction({page,snapshot,action:{action,element_ref:t.element.ref},checkAction:policy.checkAction,
    resolveMaterial:async()=>material,journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async r=>store[r.operationId]=r}});
   lastReceipt=receipt;
   if(material){expect.push(await genericReadbackExpectation(snapshot,receipt,material));await coverage.receipt(snapshot,receipt);}
   if(name==='입대일')assert.deepEqual(receipt.displayProjection,{kind:'date_precision',sourceSha256:material.sha256,displaySha256:genericHash('2020-02'),precision:'month'});
   await protocol.record(snapshot,receipt,material);await snapshot.close();snapshot=null;
  }
  assert.equal(writes,1);assert.ok(events.indexOf('verified_body')<events.indexOf('saved'));
  assert.equal(lastReceipt.saveRequested,boundary==='임시저장');assert.equal(lastReceipt.stepSaveRequested,boundary==='다음'?true:undefined);
  assert.equal(saved.stepResumeItemAnswerDto.basicInfoGroupAnswers.name,'preserved');assert.equal(saved.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday,'2000-02-29T09:00');
  assert.equal(saved.stepResumeItemAnswerDto.militaryGroupAnswers.militaryItemAnswer.militaryPeriod.startDate,'2020-02-01T09:00');
  assert.equal(journal.protocol.fields['militaryGroupAnswers.militaryItemAnswer.militaryPeriod.startDate'].text,'2020-02-29');
  assert.equal(protocol.preservation().wholeFormComplete,false);assert.equal(coverage.summary().existingUnverifiedFields,0);
  assert.equal(expect.length,5);assert.equal(expect[3].stateSha256,genericHash(JSON.stringify('2020-02')));
  const changed={...structuredClone(journal.protocol.before),answer:saved,principal:saved};protocol.verifyReadbackPreservation(changed);
  const fresh=await browser.newContext();try{
   const rp=await fresh.newPage();let readWrites=0;
   await rp.route('**/*',route=>{const r=route.request();if(r.method()!=='GET'){readWrites++;return route.abort();}
    if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:saved,headers});
    return route.fulfill({body:'<body>synthetic readback</body>',contentType:'text/html'});});
   await rp.goto(target.pageUrl);await rp.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
   const result=await readGenericMrsExpectations(rp,expect);assert.equal(result.fields.length,5);assert.ok(result.fields.every(r=>r.status==='exact_match'));
   protocol.verifyReadbackPreservation(result.current);assert.equal(readWrites,0);
  }finally{await fresh.close();}
  if(boundary==='다음'){
   let freshWrites=0;
   const openReadback=async({applicationUrl})=>{
    const context=await browser.newContext(),page=await context.newPage(),audit={readOnly:true,allowedWriteRequests:0,blockedWriteRequests:0};
    await context.route('**/*',route=>{const r=route.request();if(!['GET','HEAD','OPTIONS'].includes(r.method())){audit.blockedWriteRequests++;return route.abort();}
     return route.fallback();});
    await page.route('**/*',route=>{const r=route.request();if(!['GET','HEAD','OPTIONS'].includes(r.method()))return route.fallback();
     if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:saved,headers});
     return route.fulfill({body:'<body>synthetic readback</body>',contentType:'text/html'});});
    await page.goto(applicationUrl);await page.evaluate(async()=>{localStorage.setItem('nmrs-access-token','synthetic');
     await fetch('/telemetry',{method:'POST',body:'synthetic'}).catch(()=>{});});
    return {page,audit:()=>audit,close:async()=>{freshWrites+=audit.allowedWriteRequests;await context.close();}};
   };
   const args={sourcePage:page,openReadback,state:protocol.state,check:async()=>{}};
   const readback=await verifyGenericMrsStepReadback(args);
   assert.equal(readback.status,'verified');assert.equal(readback.blockedWriteRequests,1);assert.equal(readback.wholeFormComplete,false);
   assert.deepEqual(readback.manifest,protocol.state.draft.after);
   assert.equal(readback.manifestSha256,genericPlanDigest(readback.manifest));
   assert.notEqual(readback.manifestSha256,readback.manifest.formSha256);
   const savedRead=()=>verifyGenericReadback({sourcePage:page,openReadback,expectations:expect,
    context:{allowedOrigin:new URL(target.pageUrl).origin,assertCurrent:async()=>{}},assertPublicUrl:async()=>{}});
   const persisted=await savedRead();assert.equal(persisted.status,'verified');assert.equal(persisted.writeRequests,0);
   assert.equal(persisted.fields.length,5);assert.ok(persisted.fields.every(f=>f.status==='exact_match'));
   const birthday=saved.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday;
   saved.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday='2001-01-01T09:00';
   await assert.rejects(()=>verifyGenericMrsStepReadback(args),/READBACK_CHANGED/);
   const changedRead=await savedRead();assert.notEqual(changedRead.status,'verified');
   saved.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday=birthday;assert.equal(freshWrites,0);
   // 전송 장부는 별도 중앙/정책 시험에서 검증한다. 여기서는 확인 결과를 받은 전환 경계만 시험한다.
   const network={writeRequests:1,requestHashes:[{responseReceived:true,httpStatus:200,bodySha256:journal.protocol.draft.bodySha256}]};
   const receipt={...lastReceipt,network};
   await assert.rejects(()=>protocol.advance(readback,receipt),/STEP_CHANGED/);
   await page.goto(target.pageUrl.replace('step=1','step=3'));await assert.rejects(()=>protocol.advance(readback,receipt),/STEP_CHANGED/);
   await page.goto(target.pageUrl.replace('step=1','step=2'));
   await assert.rejects(()=>protocol.advance({...readback,status:'partial'},receipt),/SAVE_UNCONFIRMED/);
   await assert.rejects(()=>protocol.advance({...readback,freshContext:false},receipt),/SAVE_UNCONFIRMED/);
   await assert.rejects(()=>protocol.advance({...readback,writeRequests:1},receipt),/SAVE_UNCONFIRMED/);
   await assert.rejects(()=>protocol.advance({...readback,manifestSha256:'0'.repeat(64)},receipt),/SAVE_UNCONFIRMED/);
   await assert.rejects(()=>protocol.advance({...readback,manifest:{...readback.manifest,formSha256:'0'.repeat(64)}},receipt),/SAVE_UNCONFIRMED/);
   await assert.rejects(()=>protocol.advance(readback,{...receipt,network:{...network,writeRequests:2}}),/SAVE_UNCONFIRMED/);
   await protocol.advance(readback,receipt);assert.equal(journal.protocol,undefined);assert.ok(journal.protocolSteps[target.pageUrl].readbackConfirmed);
   await assert.rejects(()=>protocol.advance(readback,receipt),/STEP_REPEATED/);assert.equal(writes,1);
  }
  changed.answer=structuredClone(saved);changed.answer.stepResumeItemAnswerDto.basicInfoGroupAnswers.email='wrong@example.invalid';// 승인 칸 밖의 값이 저장 후 달라지면 멈추지 않고 확인 필요로 남긴다(ADR-0173).
  protocol.verifyReadbackPreservation(changed);assert.equal(journal.readbackWarnings.length,1);
  assert.equal(journal.readbackWarnings[0].kind,'unapproved_part_differs_after_save');assert.ok(journal.readbackWarnings[0].formChanged||journal.readbackWarnings[0].principalChanged);
  await coverage.close();
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});

for(const reuse of [false,true])test(`사진 제어 소멸 뒤 원본 참조 보존: ${reuse?'이전 참조 재사용·외부 전송 0':'새 전송 1'}`,{timeout:30000},async()=>{
 const browser=await chromium.launch({headless:true});let policy,snapshot;
 try{
  const page=await browser.newPage(),events=[],journal={};let protocol,plan,transfers=0;
  const c={item:{itemSn:11,sn:77,title:'기본정보',childrenItemList:[{itemSn:117,title:'사진',activeStatus:'ACTIVE'}]}};
  const initial={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'preserved',resumePictureFileUid:null}}};
  const html=`<meta charset="utf-8"><div id="77"><div id="photo" tabindex="0"><input type="file" hidden accept="image/png,image/jpeg" onchange="crop(this)"><p>사진 등록</p></div></div>
  <script>function crop(input){const d=document.createElement('div'),file=input.files[0];d.innerHTML='<img alt="Crop me"><button>저장</button><button>취소</button>';document.body.append(d);d.querySelector('img').src=URL.createObjectURL(file);
  d.querySelector('button').onclick=async()=>{const data=new FormData();data.append('file',new Blob(['synthetic-crop'],{type:'image/jpeg'}),file.name);
  const r=await fetch('https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/upload/resume?systemResumeItemSn=117',{method:'POST',body:data});if(!r.ok)return;
  document.querySelector('#photo').innerHTML='<img src="https://files.example.test/photo"><button id="resume-picture-unregister-button">사진 삭제</button>';d.remove();};}</script>`;
  const headers={'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
  let source;
  await page.route('**/*',async route=>{const r=route.request();
   if(r.method()==='POST'){
    if(reuse)return route.fallback();
    const proof=await protocol.verifyRequest({request:r,plan,evidence:{mrs:true,mrsPhotoOriginal:true}});
    assert.equal(proof.proof.protocol.stage,'upload_file');assert.equal(proof.proof.sourceSha256,genericHash(source));
    await protocol.dispatchAuthorized({request:r,plan,verified:proof,route:{fetch:async opts=>{
      transfers++;const form=await new Response(opts.postData,{headers:{'Content-Type':opts.headers['content-type']}}).formData();
      assert.deepEqual(Buffer.from(await form.get('file').arrayBuffer()),source);assert.equal(form.get('file').type,'image/png');events.push('original_uploaded');
      return {ok:()=>true,body:async()=>Buffer.from(JSON.stringify({fileUid:'synthetic-uid',originalFileName:'synthetic.png'}))};
     },fulfill:async ({body})=>route.fulfill({json:JSON.parse(body),headers})}});return;
   }
   if(r.method()!=='GET')return route.abort();
   if(r.url().includes('/attach-file/presigned-url'))return route.fulfill({json:{url:'https://files.example.test/photo'},headers});
   if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?c:initial,headers});
   if(r.url()==='https://files.example.test/photo')return route.fulfill({body:source,contentType:'image/png',headers});
   return route.fulfill({body:html,contentType:'text/html'});
  });
  await page.goto(target.pageUrl);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  source=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=4;c.height=5;c.getContext('2d').fillRect(0,0,4,5);return c.toDataURL('image/png').split(',')[1];}),'base64');
  protocol=await createGenericMrsProtocol({page,journal,persist:async s=>events.push(s),assertCurrent:async()=>{},assertPublicUrl:async()=>{},
   recoverPhoto:reuse?async()=>({uid:'synthetic-uid',name:'synthetic.png',size:source.length,sha256:genericHash(source),mimeType:'image/png',systemItem:117}):undefined});
  if(reuse){
   const refresh={url:()=>target.pageUrl.split('/v1/')[0]+'/jobflex-auth/v1/applicant/token',method:()=>'POST',postData:()=>null,
    redirectedFrom:()=>null,isNavigationRequest:()=>false,frame:()=>page.mainFrame()};let refreshes=0;
   const route={fetch:async options=>{assert.equal(options.maxRedirects,0);refreshes++;return{ok:()=>true,status:()=>200};},fulfill:async()=>{}};
   assert.equal(await protocol.dispatchSessionMaintenance({request:refresh,route}),true);assert.equal(refreshes,1);
   assert.equal(await protocol.dispatchSessionMaintenance({request:{...refresh,url:()=>refresh.url()+'?scope=write'},route}),true);assert.equal(refreshes,2);
   const jwtReissue={...refresh,url:()=>'https://api-mrs-apl.recruiter.co.kr/applicant/auth/v1/token/re-issue',resourceType:()=>'xhr',
    headers:()=>assert.fail('기존 인증 헤더를 읽거나 바꾸지 않는다')};
   const renewed={ok:()=>true,status:()=>200};let renewedResponse;
   assert.equal(await protocol.dispatchSessionMaintenance({request:jwtReissue,route:{
    fetch:async options=>{assert.deepEqual(options,{maxRedirects:0,timeout:15000});return renewed;},
    fulfill:async value=>{renewedResponse=value;}}}),true);
   assert.deepEqual(renewedResponse,{response:renewed});
   assert.equal(journal.protocol.sessionRefreshAttempts.at(-1).endpoint,'jwt_reissue');
   for(const change of [{method:()=>'GET'},{postData:()=>'{}'},{redirectedFrom:()=>({})},{frame:()=>({})},
    {isNavigationRequest:()=>true},{resourceType:()=>'document'}])
    await assert.rejects(protocol.dispatchSessionMaintenance({request:{...jwtReissue,...change},route}),/LOGIN_REFRESH_CHANGED/);
   for(const url of [jwtReissue.url()+'?scope=write',jwtReissue.url()+'#changed',jwtReissue.url()+'/',
    jwtReissue.url().replace('api-mrs-apl.recruiter.co.kr','wins21.recruiter.co.kr'),jwtReissue.url().replace('api-mrs-apl.recruiter.co.kr','foreign.example')])
    assert.equal(await protocol.dispatchSessionMaintenance({request:{...jwtReissue,url:()=>url},route}),false);
   for(const status of [401,403,302,500]){
    await assert.rejects(protocol.dispatchSessionMaintenance({request:jwtReissue,route:{fetch:async()=>({ok:()=>false,status:()=>status}),
     fulfill:async()=>assert.fail('JWT 인증 거절을 성공으로 바꾸지 않는다')}}),status===401||status===403?/PC_LOGIN_EXPIRED/:/PC_SESSION_REFRESH_UNAVAILABLE/);
    assert.equal(journal.protocol.sessionRefreshAttempts.at(-1).endpoint,'jwt_reissue');
    assert.deepEqual(Object.keys(journal.protocol.sessionRefreshAttempts.at(-1)).sort(),['at','endpoint','status']);
   }
   await page.evaluate(()=>history.replaceState(null,'','?step=2'));
   await assert.rejects(protocol.dispatchSessionMaintenance({request:jwtReissue,route}),/LOGIN_REFRESH_CHANGED/);
   await page.evaluate(()=>history.replaceState(null,'','?step=1'));
   for(const change of [{postData:()=>'{"password":"synthetic"}'},{redirectedFrom:()=>({})},{frame:()=>({})}])
    await assert.rejects(()=>protocol.dispatchSessionMaintenance({request:{...refresh,...change},route}),/LOGIN_REFRESH_CHANGED/);
   for(const query of ['?other=1','?scope=admin','?scope=write&scope=write','?scope=write&other=1'])
    assert.equal(await protocol.dispatchSessionMaintenance({request:{...refresh,url:()=>refresh.url()+query},route}),false);
   assert.equal(refreshes,2);
   for(const status of [401,403,404,429,500,503]){
    await assert.rejects(protocol.dispatchSessionMaintenance({request:refresh,route:{fetch:async()=>({ok:()=>false,status:()=>status})}}),
     status===401||status===403?/PC_LOGIN_EXPIRED/:/PC_SESSION_REFRESH_UNAVAILABLE/);
    assert.deepEqual(Object.keys(journal.protocol.sessionRefreshAttempts.at(-1)).sort(),['at','endpoint','status']);
    assert.equal(journal.protocol.sessionRefreshAttempts.at(-1).status,status);
   }
   await assert.rejects(protocol.dispatchSessionMaintenance({request:refresh,route:{fetch:async()=>{throw Error('private URL');}}}),/PC_SESSION_REFRESH_UNAVAILABLE/);
   assert.equal(journal.protocol.sessionRefreshAttempts.at(-1).status,null);
   const rejected={ok:()=>false,status:()=>401};let forwarded=null;
   assert.equal(await protocol.dispatchSessionMaintenance({request:{...refresh,url:()=>refresh.url()+'?scope=write'},
    route:{fetch:async()=>rejected,fulfill:async value=>{forwarded=value;}}}),true);
   assert.equal(forwarded.response,rejected);assert.equal(forwarded.response.status(),401);
   await assert.rejects(protocol.dispatchSessionMaintenance({request:{...refresh,url:()=>target.pageUrl.split('/v1/')[0]+'/app/applicant/v2/keepLogin'},
    route:{fetch:async()=>rejected,fulfill:async()=>assert.fail('실제 세션 거절은 통과시키지 않는다')}}),/PC_LOGIN_EXPIRED/);
  }
  const context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:'https://wins21.recruiter.co.kr',assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,readOrigins:protocol.readOrigins,
   assertPublicUrl:async()=>{},assertCurrent:async()=>{},authorize:async p=>{plan=p;return {leaseId:'lease',requestSha256:genericPlanDigest(p),requests:[],expiresAt:new Date(Date.now()+55000).toISOString()};}});
  snapshot=await captureGenericActionPage(page,context);const t=[...snapshot.targets.values()].find(t=>t.meta.name==='증명사진');assert.ok(t);
  const sha=genericHash(source),material={ownerId:'1',jobId:'job',approved:true,materialRef:'photo',revision:'1',kind:'file',purpose:'PHOTO',sha256:sha,
   file:{name:'synthetic.png',mimeType:'image/png',sizeBytes:source.length,sha256:sha}};
  const receipt=await executeGenericAction({page,snapshot,action:{action:'upload',element_ref:t.element.ref},checkAction:policy.checkAction,
   resolveMaterial:async()=>material,resolveFile:async()=>Buffer.from(source),journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  assert.equal(receipt.uploadCompleteVerified,true);assert.equal(transfers,reuse?0:1);assert.equal(await page.locator('input[type=file]').count(),0);
  if(reuse){assert.equal(receipt.protocolUpload.reusedReference,true);assert.equal(receipt.protocolUpload.externalUploadRequests,0);assert.equal(receipt.network.writeRequests,0);}
  const expectation=await genericReadbackExpectation(snapshot,receipt,material);assert.equal(expectation.protocol.upload.sha256,sha);
  await protocol.record(snapshot,receipt,material);assert.ok(events.indexOf(reuse?'protocol_upload_reference_reused':'protocol_upload_verified')<events.indexOf('protocol_field_acknowledged'));
  assert.equal(journal.protocol.uploads['basicInfoGroupAnswers.resumePictureFileUid'].uid,'synthetic-uid');
  await assert.rejects(protocol.prepare({target:t,material,uploadMaterials:[material],payloads:[{buffer:source}],plan,evidence:{}}),/EXISTING_FILE/);
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
