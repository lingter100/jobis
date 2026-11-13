import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { AgentClient } from '../src/agent-client.mjs';
import { genericActionTransport,runGenericActionJob } from '../src/generic-action-runner.mjs';
import { genericHash,genericDigest,genericPlanDigest } from '../src/generic-action-policy.mjs';

test('결과 보고 뒤 늦은 heartbeat 거절은 보관할 브라우저의 취소 신호가 아니다',async t=>{
  const expiresAt=new Date(Date.now()+60000).toISOString(),device={deviceId:randomUUID(),ownerId:'7',expiresAt};
  const job={id:randomUUID(),deviceId:device.deviceId,ownerId:'7',state:'observing',executionMode:'generic-action.v1',applicationUrl:'https://example.com/form',expiresAt};
  const program={id:randomUUID(),ownerId:'7',jobId:job.id,deviceId:device.deviceId,origin:'https://example.com',expiresAt,
    inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64),allowedActions:['fill'],maxSteps:10,approvedMaterials:[]};
  let tick,rejectHeartbeat,started,signal;
  const pending=new Promise((_,reject)=>rejectHeartbeat=reject),entered=new Promise(resolve=>started=resolve);
  t.mock.method(globalThis,'setInterval',callback=>{tick=callback;return 1;});
  t.mock.method(globalThis,'clearInterval',()=>{});
  await assert.rejects(runGenericActionJob({job,device,assertOwner:async()=>{},
    store:{read:async()=>null,write:async()=>{}},transport:{program:async()=>program,result:async()=>({accepted:true})},
    jobs:{event:async()=>{started();return pending;}},
    openPage:async(_input,abort)=>{signal=abort;tick();await entered;throw Error('PC_INPUT_FORM_NOT_READY');}
  }),/PC_INPUT_FORM_NOT_READY/);
  rejectHeartbeat(Error('INPUT_JOB_STATE_CHANGED'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(signal.aborted,false);
});

test('첫 관찰 전 실패도 승인 프로그램의 첨부 분모와 오류를 보존한다',async()=>{
  const expiresAt=new Date(Date.now()+60000).toISOString(),device={deviceId:randomUUID(),ownerId:'7',expiresAt};
  const job={id:randomUUID(),deviceId:device.deviceId,ownerId:'7',state:'observing',executionMode:'generic-action.v1',
    applicationUrl:'https://example.com/form',expiresAt};
  const program={id:randomUUID(),ownerId:'7',jobId:job.id,deviceId:device.deviceId,origin:'https://example.com',expiresAt,
    inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64),allowedActions:['fill'],maxSteps:10,
    approvedMaterials:[{materialRef:'file:1',kind:'file'},{materialRef:'file:2',kind:'file'},{materialRef:'profile:name',kind:'profile'}]};
  const reported=[],entries=new Map();let calls=0;
  await assert.rejects(runGenericActionJob({job,device,assertOwner:async()=>{},
    store:{read:async key=>entries.get(key),write:async(key,value)=>entries.set(key,structuredClone(value))},
    transport:{program:async()=>program,suggest:async()=>{calls++;throw Error('NO_MODEL_CALL_EXPECTED');},
      result:async(_device,_job,result)=>{reported.push(result);return{accepted:true};}},
    jobs:{event:async()=>{throw Error('RESULT_MUST_PRESERVE_COMPLETION');}},
    openPage:async()=>{throw Object.assign(new Error('PC_INPUT_FORM_NOT_READY'),{code:'PC_INPUT_FORM_NOT_READY'});},
  }),/PC_INPUT_FORM_NOT_READY/);
  assert.equal(calls,0);assert.equal(reported.length,1);assert.equal(reported[0].completion.approvedFileCount,2);
  assert.equal(reported[0].errorCode,'PC_INPUT_FORM_NOT_READY');assert.deepEqual(reported[0].receipts,[]);
  assert.equal(reported[0].completion.coverage.observedFields,0);
  assert.equal(reported[0].completion.coverage.wholeFormComplete,false);
});

test('결과 보고 거절은 원래 실행 오류와 분리하고 failed 계약에서도 실패 종류를 보존한다',async()=>{
  const expiresAt=new Date(Date.now()+60000).toISOString(),device={deviceId:randomUUID(),ownerId:'7',expiresAt};
  const job={id:randomUUID(),deviceId:device.deviceId,ownerId:'7',state:'observing',executionMode:'generic-action.v1',
    applicationUrl:'https://example.com/form',expiresAt};
  const program={id:randomUUID(),ownerId:'7',jobId:job.id,deviceId:device.deviceId,origin:'https://example.com',expiresAt,
    inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64),allowedActions:['select'],maxSteps:10,approvedMaterials:[]};
  const entries=new Map(),events=[];let reports=0;
  await assert.rejects(runGenericActionJob({job,device,assertOwner:async()=>{},
    store:{read:async key=>entries.get(key),write:async(key,value)=>entries.set(key,structuredClone(value))},
    transport:{program:async()=>program,result:async()=>{reports++;throw Object.assign(Error('private body must not be logged'),{code:'WEB_ACTION_RECEIPT_ACK_REQUIRED',status:409});}},
    jobs:{event:async(_device,_job,event,data)=>events.push({event,...data})},
    openPage:async()=>{throw Error('PC_GENERIC_OPTION_REQUIRES_USER');}
  }),/PC_GENERIC_OPTION_REQUIRES_USER/);
  const saved=entries.get('generic-job-'+job.id);
  assert.equal(reports,1);assert.equal(saved.errorCode,'PC_GENERIC_OPTION_REQUIRES_USER');
  assert.deepEqual(saved.resultReportFailure,{errorCode:'WEB_ACTION_RECEIPT_ACK_REQUIRED',status:409});
  assert.equal(JSON.stringify(saved).includes('private body'),false);
  assert.deepEqual(events.filter(row=>row.event==='failed'),[{event:'failed',errorCode:'PC_INPUT_OPTION_REQUIRES_USER'}]);
});

test('앱 클라이언트·중앙 계약 목업·보호 기록을 연결하고 완료 입력 재실행을 막는다',async()=>{
  let saved=0,storedName='';
  const html=(value=storedName,optional=false)=>`<label>Name<input ${optional?'':'required'} name="name" value="${value}" oninput="window.testInputWrites=(window.testInputWrites??0)+1"></label>${optional?'<label hidden>Hidden<input></label><label>Disabled<input disabled></label>':''}<button type="button" onclick="window.testNextClicks=(window.testNextClicks??0)+1;this.remove()">Next</button><button type="button" onclick="fetch('/draft',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:document.querySelector('input').value})})">Save draft</button>`;
  const server=createServer((request,response)=>{if(request.method==='POST'){const chunks=[];request.on('data',chunk=>chunks.push(chunk));
    request.on('end',()=>{storedName=JSON.parse(Buffer.concat(chunks)).name;saved++;response.end('{}');});}
    else{response.setHeader('content-type','text/html;charset=utf-8');response.end(request.url==='/radio'?'<label>A<input type="radio" name="choice" value="a"></label><label>B<input type="radio" name="choice" value="b"></label>':request.url==='/optional'?html('',true):request.url==='/empty'?html(''):html());}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port,expiresAt=new Date(Date.now()+120000).toISOString();
  const device={deviceId:'11111111-1111-4111-8111-111111111111',ownerId:'7',credential:'mock-device-credential',expiresAt};
  const job={id:'22222222-2222-4222-8222-222222222222',deviceId:device.deviceId,ownerId:'7',state:'observing',
    executionMode:'generic-action.v1',applicationUrl:origin+'/form',expiresAt,leaseToken:'a'.repeat(64),actionProgram:{id:'program-1'}};
  const program={id:'program-1',ownerId:'7',jobId:job.id,deviceId:device.deviceId,origin,expiresAt,
    inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'b'.repeat(64),allowedActions:['fill','click','done','needs_user_input'],maxSteps:10};
  const original='Original 원문',requests=[],results=[];let currentObservation,suggestions=0;
  const material={approved:true,ownerId:'7',jobId:job.id,materialRef:'profile:name',revision:'1',kind:'profile',text:original,sha256:genericHash(original)};
  const client=new AgentClient('https://k15b103.p.ssafy.io:28443',async(url,options)=>{
    const body=JSON.parse(options.body);requests.push({url,body});
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.ok(options.signal);
    assert.equal(options.headers.Authorization,'Bearer mock-device-credential');assert.equal(options.headers.Origin,undefined);
    assert.equal(body.leaseToken,job.leaseToken);assert.equal(body.expectedOwnerId,'7');
    const operation=url.split('/').at(-1);let response;
    if(operation==='program')response=program;
    else if(operation==='suggest'){
      suggestions++;
      assert.equal(JSON.stringify(body).includes(original),false);currentObservation=body;
      if(suggestions===2){assert.equal(saved,0);assert.equal(requests.some(row=>row.url.endsWith('/authorize')),false);
        assert.equal(JSON.parse(body.history.at(-1)).result,'save_blocked');}
      const field=body.elements.find(element=>element.name==='Name'),save=body.elements.find(element=>element.name==='Save draft');
      response={contractVersion:'web-action-suggestion.v1',jobId:job.id,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,
        sequence:body.sequence,observationHash:genericDigest(body.elements),modelRef:'mock-policy-not-trained-model',
        suggestion:suggestions===1||field.valuePresent?{action:'click',element_ref:save.ref}:{action:'fill',element_ref:field.ref},
        inputAuthorized:false,submissionAuthorized:false};
    }else if(operation==='resolve')response=material;
    else if(operation==='authorize'){
      assert.equal(body.observationHash,genericDigest(currentObservation.elements));
      assert.equal(body.requestSha256,genericPlanDigest(body.plan));
      response={leaseId:'lease-'+body.sequence,requestSha256:genericPlanDigest(body.plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]};
    }else if(operation==='request-authorize'){
      assert.equal(saved,0,'실제 요청은 중앙 단발 허가 전까지 전송하지 않는다');
      assert.equal(JSON.stringify(body).includes(original),false);assert.equal(body.proof.originalPreserved,true);
      assert.equal(body.proof.effect,'draft_save');assert.deepEqual(body.proof.materialHashes,[material.sha256]);
      const {proofSha256,...proof}=body.proof;assert.equal(proofSha256,genericPlanDigest({request:body.request,proof}));
      response={leaseId:body.leaseId,method:body.request.method,url:body.request.url,bodySha256:body.request.bodySha256,
        maxBytes:body.request.sizeBytes,count:1,proofSha256,expiresAt:new Date(Date.now()+10000).toISOString()};
    }else if(operation==='receipt'){assert.equal(body.receipt.submissionAuthorized,false);response={accepted:true,
      operationId:body.receipt.operationId,receiptSha256:genericPlanDigest(body.receipt),persisted:false,submissionAuthorized:false};}
    else if(operation==='result'){results.push(body);response={accepted:true};}
    else throw Error('Unexpected mock operation');
    return new Response(JSON.stringify(response),{headers:{'content-type':'application/json'}});
  });
  const entries=new Map(),store={async read(key){return structuredClone(entries.get(key)??null);},async write(key,value){entries.set(key,structuredClone(value));}};
  const jobs={async event(){return {id:job.id,ownerId:'7',deviceId:device.deviceId,state:'observing'};}};
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  let opens=0,readbacks=0;
  // 첫 시나리오는 단일 단계 저장이다. 아래 다단계 시나리오에서는 Next를 그대로 검증한다.
  const openPage=async()=>{opens++;const context=await browser.newContext(),page=await context.newPage();await page.goto(job.applicationUrl);
    await page.getByRole('button',{name:'Next',exact:true}).evaluate(e=>e.remove());return {page,close:()=>context.close()};};
  const openReadback=async()=>{readbacks++;const context=await browser.newContext(),page=await context.newPage();
    await context.route('**/*',route=>route.request().method()==='GET'?route.continue():route.abort());await page.goto(job.applicationUrl);
    return {page,audit:()=>({readOnly:true,allowedWriteRequests:0,blockedWriteRequests:0}),close:()=>context.close()};};
  const args={job,device,jobs,transport:genericActionTransport(client),store,openPage,openReadback,assertOwner:async()=>{},allowLoopbackForTest:true};
  try{
    const result=await runGenericActionJob(args);
    assert.equal(result.status,'save_requested_unverified');assert.equal(saved,1);assert.equal(opens,1);
    assert.equal(results.length,1);assert.equal(results[0].submissionAuthorized,false);
    assert.equal(result.readback.status,'verified');assert.equal(results[0].readback.fields[0].status,'exact_match');assert.equal(readbacks,1);
    const journal=entries.get('generic-job-'+job.id);assert.equal(journal.phase,'save_requested_unverified');
    assert.equal(journal.receipts.length,2);assert.equal(JSON.stringify(journal).includes(original),false);
    const observationRecord=entries.get(journal.latestObservationKey);
    assert.equal(observationRecord.schema,'generic-action-observation-record.v1');
    assert.equal(observationRecord.request.elements.some(row=>Object.hasOwn(row,'value')),false);
    assert.equal(JSON.stringify(observationRecord).includes(job.leaseToken),false);
    assert.equal(JSON.stringify(observationRecord).includes(device.credential),false);
    assert.deepEqual(observationRecord.response,{observationHash:genericDigest(currentObservation.elements),
      modelRef:'mock-policy-not-trained-model',suggestion:{action:'click',element_ref:currentObservation.elements.find(item=>item.name==='Save draft').ref},approvedMaterialOrder:[]});
    assert.equal(journal.suggestionHttpRequests,3);
    assert.equal(journal.saveRecoveries.length,1);assert.equal(journal.saveRecoveries[0].writeDispatched,false);
    const before=structuredClone(journal),requestCount=requests.length;
    await assert.rejects(runGenericActionJob(args),/RESTART_REQUIRES_REVIEW/);
    assert.deepEqual(entries.get('generic-job-'+job.id),before);assert.equal(saved,1);assert.equal(opens,1);assert.equal(requests.length,requestCount);
    const abort=new AbortController();abort.abort();await assert.rejects(client.actionCall(device,job,'suggest',{},abort.signal),{name:'AbortError'});
    assert.equal(requests.length,requestCount);
    // 모델이 일찍 done을 반환해도 선택 입력칸의 기존값을 원문 확인 완료로 세지 않는다.
    const stoppedJob={...job,id:randomUUID()},stoppedResults=[];
    const stopped=await runGenericActionJob({...args,job:stoppedJob,transport:{
      program:async()=>({...program,jobId:stoppedJob.id}),
      suggest:async(_device,input,body)=>({contractVersion:'web-action-suggestion.v1',jobId:input.id,siteSessionId:body.siteSessionId,
        pageRevision:body.pageRevision,sequence:body.sequence,observationHash:genericDigest(body.elements),
        inputAuthorized:false,submissionAuthorized:false,suggestion:{action:'done',element_ref:null}}),
      result:async(_device,_job,body)=>{stoppedResults.push(body);return{accepted:true};},
      authorize:async()=>{throw Error('EARLY_DONE_MUST_NOT_WRITE');},
    }});
    assert.equal(stopped.status,'model_stopped_unverified');assert.equal(saved,1);
    assert.equal(stoppedResults[0].completion.coverage.observedFields,1);
    assert.equal(stoppedResults[0].completion.coverage.existingUnverifiedFields,1);
    assert.equal(stoppedResults[0].completion.coverage.confirmedFields,0);
    assert.equal(stoppedResults[0].completion.coverage.wholeFormComplete,false);
    const stoppedJournal=entries.get('generic-job-'+stoppedJob.id);
    assert.equal(stoppedJournal.receipts.length,0);
    assert.deepEqual(entries.get(stoppedJournal.latestObservationKey).response.suggestion,{action:'done',element_ref:null});
    // 다음 화면으로 떠나기 전에 기존 원문 대조를 요청하고, 일치 확인은 재입력 없이 ACK한다.
    const comparisonJob={...job,id:randomUUID()};let comparisonCalls=0,comparisonWrites,comparisonClicks;
    const compared=await runGenericActionJob({...args,job:comparisonJob,
      openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(comparisonJob.applicationUrl);
        return{page,close:async()=>{({writes:comparisonWrites,next:comparisonClicks}=await page.evaluate(()=>({writes:window.testInputWrites??0,next:window.testNextClicks??0})));await context.close();}};},
      transport:{program:async()=>({...program,jobId:comparisonJob.id}),
        suggest:async(_device,input,body)=>{comparisonCalls++;
          if(comparisonCalls===2)assert.equal(JSON.parse(body.history.at(-1)).result,'next_step_blocked');
          const action=comparisonCalls===2?'fill':comparisonCalls===4?'done':'click';
          return{contractVersion:'web-action-suggestion.v1',jobId:input.id,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,
            sequence:body.sequence,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
            suggestion:{action,element_ref:action==='done'?null:body.elements.find(row=>row.name===(action==='fill'?'Name':'Next')).ref}};},
        resolve:async()=>({...material,jobId:comparisonJob.id}),
        authorize:async(_device,_job,body)=>({leaseId:'comparison-'+body.sequence,requestSha256:genericPlanDigest(body.plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
        receipt:async(_device,_job,body)=>({accepted:true,operationId:body.receipt.operationId,receiptSha256:genericPlanDigest(body.receipt),persisted:false,submissionAuthorized:false}),
        result:async()=>({accepted:true})}});
    assert.equal(compared.status,'model_stopped_unverified');assert.equal(comparisonWrites,0);assert.equal(comparisonClicks,1);assert.equal(saved,1);
    const comparisonJournal=entries.get('generic-job-'+comparisonJob.id);
    assert.equal(comparisonJournal.saveRecoveries[0].boundary,'before_next_step');
    assert.equal(comparisonJournal.receipts[0].alreadyMatched,true);assert.equal(comparisonJournal.receipts[0].writeAttempted,false);
    assert.equal(comparisonJournal.completion.coverage.confirmedFields,1);
    // 빈 선택 항목도 떠나기 전에 확인하되 실제 승인 자료 없음이 확인되면 입력 없이 다음을 허용한다.
    const optionalJob={...job,id:randomUUID(),applicationUrl:origin+'/optional'};let optionalCalls=0,optionalWrites,optionalClicks;
    await runGenericActionJob({...args,job:optionalJob,
      openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(optionalJob.applicationUrl);
        return{page,close:async()=>{({writes:optionalWrites,next:optionalClicks}=await page.evaluate(()=>({writes:window.testInputWrites??0,next:window.testNextClicks??0})));await context.close();}};},
      transport:{program:async()=>({...program,jobId:optionalJob.id}),
        suggest:async(_device,input,body)=>{optionalCalls++;
          if(optionalCalls===2){const feedback=JSON.parse(body.history.at(-1));
            assert.equal(feedback.result,'next_step_blocked');assert.equal(feedback.issues.length,1);
            assert.equal(feedback.issues[0].issue,'observed_field_not_reviewed');
            assert.equal(entries.get('generic-job-'+optionalJob.id).receipts.length,0);}
          const action=optionalCalls===2?'fill':optionalCalls===4?'done':'click';
          return{contractVersion:'web-action-suggestion.v1',jobId:input.id,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,
            sequence:body.sequence,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
            suggestion:{action,element_ref:action==='done'?null:body.elements.find(row=>row.name===(action==='fill'?'Name':'Next')).ref}};},
        resolve:async()=>{throw Object.assign(Error('WEB_ACTION_MATERIAL_MISSING'),{code:'WEB_ACTION_MATERIAL_MISSING'});},
        authorize:async(_device,_job,body)=>{assert.equal(optionalCalls,3);assert.equal(body.plan.action.action,'click');
          return{leaseId:'optional-next',requestSha256:genericPlanDigest(body.plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]};},
        receipt:async(_device,_job,body)=>({accepted:true,operationId:body.receipt.operationId,receiptSha256:genericPlanDigest(body.receipt),persisted:false,submissionAuthorized:false}),
        result:async()=>({accepted:true})}});
    assert.equal(optionalCalls,4);assert.equal(optionalWrites,0);assert.equal(optionalClicks,1);assert.equal(saved,1);
    const optionalJournal=entries.get('generic-job-'+optionalJob.id);
    assert.equal(optionalJournal.completion.coverage.observedFields,1);assert.equal(optionalJournal.completion.coverage.unavailableFields,1);
    assert.equal(optionalJournal.receipts.length,1);assert.equal(optionalJournal.optionalNoMaterial.length,1);
    // 빈 선택 칸의 불확실성은 다른 항목 관찰을 막지 않지만 저장/완료 승격도 하지 않는다.
    const uncertainJob={...job,id:randomUUID(),applicationUrl:origin+'/optional'};let uncertainCalls=0,uncertainWrites;
    await runGenericActionJob({...args,job:uncertainJob,
      openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(uncertainJob.applicationUrl);
        return{page,close:async()=>{uncertainWrites=await page.evaluate(()=>window.testInputWrites??0);await context.close();}};},
      transport:{program:async()=>({...program,jobId:uncertainJob.id}),
        suggest:async(_device,input,body)=>{uncertainCalls++;
          if(uncertainCalls===2)assert.equal(JSON.parse(body.history.at(-1)).result,'optional_field_matching_deferred');
          return{contractVersion:'web-action-suggestion.v1',jobId:input.id,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,
            sequence:body.sequence,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
            suggestion:uncertainCalls===1?{action:'fill',element_ref:body.elements.find(row=>row.name==='Name').ref}:{action:'needs_user_input',element_ref:null}};},
        resolve:async()=>{throw Object.assign(Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'});},
        authorize:async()=>{throw Error('UNCERTAIN_MUST_NOT_WRITE');},
        result:async()=>({accepted:true})}});
    const uncertainJournal=entries.get('generic-job-'+uncertainJob.id);
    assert.equal(uncertainCalls,2);assert.equal(uncertainWrites,0);
    assert.equal(uncertainJournal.completion.coverage.ambiguousFields,1);assert.equal(uncertainJournal.completion.blocked,true);
    assert.equal(uncertainJournal.optionalNoMaterial[0].reason,'WEB_ACTION_MATERIAL_UNCERTAIN');
    const radioJob={...job,id:randomUUID(),applicationUrl:origin+'/radio'};let radioCalls=0,selectedRadio;
    await runGenericActionJob({...args,job:radioJob,
      openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(radioJob.applicationUrl);
        return{page,close:async()=>{selectedRadio=await page.locator('input:checked').getAttribute('value');await context.close();}};},
      transport:{program:async()=>({...program,jobId:radioJob.id,allowedActions:['click','check','done']}),
        suggest:async(_device,input,body)=>{radioCalls++;
          if(radioCalls===2)assert.equal(JSON.parse(body.history.at(-1)).result,'selected_option_does_not_match_approved_material');
          return{contractVersion:'web-action-suggestion.v1',jobId:input.id,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,
            sequence:body.sequence,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
            suggestion:radioCalls===3?{action:'done',element_ref:null}:{action:'check',element_ref:body.elements.find(row=>row.name===(radioCalls===1?'A':'B')).ref}};},
        resolve:async()=>{if(radioCalls===1)throw Object.assign(Error('WEB_ACTION_BOOLEAN_UNCONFIRMED'),{code:'WEB_ACTION_BOOLEAN_UNCONFIRMED'});
          return{...material,jobId:radioJob.id,kind:'profile',text:'B',sha256:genericHash('B')};},
        authorize:async(_device,_job,body)=>({leaseId:'radio',requestSha256:genericPlanDigest(body.plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
        receipt:async(_device,_job,body)=>({accepted:true,operationId:body.receipt.operationId,receiptSha256:genericPlanDigest(body.receipt),persisted:false,submissionAuthorized:false}),result:async()=>({accepted:true})}});
    assert.equal(radioCalls,3);assert.equal(selectedRadio,'b');
    const radioJournal=entries.get('generic-job-'+radioJob.id);assert.equal(radioJournal.receipts.length,1);
    assert.equal(radioJournal.optionReconsiderations.length,1);assert.equal(radioJournal.optionReconsiderations[0].writeDispatched,false);
    // 거절한 저장을 후보에서 제외하며 모델이 이전 ref를 다시 내도 실행 권한을 만들지 않는다.
    const blockedJob={...job,id:randomUUID(),applicationUrl:origin+'/empty'};let blockedSuggestions=0,blockedResults=0,blockedSaveRef;
    await assert.rejects(runGenericActionJob({...args,job:blockedJob,
      openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(blockedJob.applicationUrl);
        await page.getByRole('button',{name:'Next',exact:true}).evaluate(e=>e.remove());return{page,close:()=>context.close()};},
      transport:{program:async()=>({...program,jobId:blockedJob.id}),
        suggest:async(_device,input,body)=>{blockedSuggestions++;
          if(blockedSuggestions===1)blockedSaveRef=body.elements.find(row=>row.name==='Save draft').ref;
          else assert.equal(body.elements.some(row=>row.name==='Save draft'),false);
          return{contractVersion:'web-action-suggestion.v1',jobId:input.id,
          siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,sequence:body.sequence,observationHash:genericDigest(body.elements),
          inputAuthorized:false,submissionAuthorized:false,suggestion:{action:'click',element_ref:blockedSaveRef}};},
        authorize:async()=>{throw Error('BLOCKED_SAVE_MUST_NOT_AUTHORIZE');},
        result:async()=>{blockedResults++;return{accepted:true};},
      }}),/PC_GENERIC_TARGET_UNKNOWN/);
    assert.equal(blockedSuggestions,2);assert.equal(blockedResults,1);assert.equal(saved,1);
    const blockedJournal=entries.get('generic-job-'+blockedJob.id);
    assert.equal(blockedJournal.saveRecoveries.length,1);assert.equal(blockedJournal.receipts.length,0);
    for(const cause of ['uncertain_material','login_required','scope_changed']){
      const guardedJob={...job,id:randomUUID(),applicationUrl:origin+(cause==='login_required'?'/login':'/empty')};let calls=0;const failures=[];
      await assert.rejects(runGenericActionJob({...args,job:guardedJob,
        openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(guardedJob.applicationUrl);return{page,close:()=>context.close()};},
        transport:{program:async()=>({...program,jobId:guardedJob.id,...(cause==='scope_changed'?{approvedMaterials:[{materialRef:'profile:name',sha256:material.sha256}]}:{})}),
          suggest:async(_device,input,body)=>{calls++;return{contractVersion:'web-action-suggestion.v1',jobId:input.id,
            siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,sequence:body.sequence,observationHash:genericDigest(body.elements),
            inputAuthorized:false,submissionAuthorized:false,...(cause==='scope_changed'?{approvedMaterials:[{materialRef:'profile:other',sha256:'c'.repeat(64)}]}:{}),
            suggestion:{action:'fill',element_ref:body.elements.find(row=>row.name==='Name').ref}};},
          resolve:async()=>{throw Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'});},
          authorize:async()=>{throw Error('UNSAFE_RETRY_MUST_NOT_AUTHORIZE');},result:async(_device,_job,body)=>{failures.push(body);return{accepted:true};},
        }}),cause==='login_required'?/PC_LOGIN_EXPIRED/:cause==='scope_changed'?/PC_INPUT_MATERIAL_SCOPE_CHANGED/:/WEB_ACTION_MATERIAL_UNCERTAIN/);
      assert.equal(calls,cause==='login_required'?0:1);
      assert.equal(entries.get('generic-job-'+guardedJob.id).saveRecoveries,undefined);assert.equal(saved,1);
      if(cause==='uncertain_material'){
        assert.equal(failures[0].errorCode,'PC_INPUT_MATERIAL_UNCERTAIN');
        assert.equal(entries.get('generic-job-'+guardedJob.id).errorCode,'PC_INPUT_MATERIAL_UNCERTAIN');
        assert.equal(failures[0].completion.coverage.ambiguousFields,1);assert.deepEqual(failures[0].receipts,[]);
      }
    }
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
