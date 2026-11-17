import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericPausedSessions} from '../src/generic-paused-session.mjs';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {genericHash,genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {inspectGenericSelectedFiles} from '../src/generic-file-selection.mjs';

test('계정 조회 장애만 동일 작업·회원·기기의 미저장 DOM을 숨기고 차단해 보존한다',{timeout:45000},async t=>{
  let tick;
  const interval=globalThis.setInterval;
  t.mock.method(globalThis,'setInterval',(callback,ms,...args)=>ms===10000?(tick=callback,{}):interval(callback,ms,...args));
  let writes=0;
  const server=createServer((req,res)=>{if(req.method!=='GET')writes++;res.setHeader('content-type','text/html;charset=utf-8');
    res.end('<label>Name<input oninput="window.inputs=(window.inputs??0)+1"></label>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
  const retainedCases=['outage','interaction','heartbeat','network','http502','http503','http504'];
  const heartbeatErrors={network:Error('PC_NETWORK_UNAVAILABLE'),...Object.fromEntries([200,401,403,409,502,503,504]
    .map(status=>['http'+status,Object.assign(Error('PC_RESPONSE_INVALID'),{status})]))};
  try{for(const scenario of ['outage','interaction','heartbeat',...Object.keys(heartbeatErrors),'logout','different-owner','local-owner-changed','missing-local-check','journal-changed','program-changed','expired','expired-during-hide','hide-failed']){
    const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
    const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,executionMode:'generic-action.v1',state:'observing',applicationUrl:origin+'/form',expiresAt};
    const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,
      inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64),allowedActions:['fill'],maxSteps:4,approvedMaterials:[]};
    const material={materialRef:'profile:name',kind:'profile',approved:true,ownerId:'7',jobId:job.id,revision:'1',text:'Synthetic',sha256:genericHash('Synthetic')};
    let failure,live,held,hideCount=0,localChecks=0,authorizations=0,original,signal;
    const entries=new Map(),store={read:async key=>structuredClone(entries.get(key)??null),write:async(key,value)=>{
      if(scenario==='journal-changed'&&failure)value.ownerId='8';
      entries.set(key,structuredClone(value));}};
    const pauses=createGenericPausedSessions({store});
    const transport={program:async()=>program,
      suggest:async(_device,_job,body)=>({contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:body.sequence,
        siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,observationHash:genericDigest(body.elements),
        suggestion:{action:'fill',element_ref:body.elements[0].ref},inputAuthorized:false,submissionAuthorized:false}),
      resolve:async()=>material,authorize:async(_device,_job,body)=>{authorizations++;return {leaseId:randomUUID(),requestSha256:body.requestSha256,expiresAt,requests:[]};},
      receipt:async(_device,_job,{receipt})=>{
        original=structuredClone(receipt);
        failure=scenario==='logout'?'PC_APP_SIGNIN_REQUIRED':scenario==='different-owner'?'PC_APP_ACCOUNT_CHANGED':
          scenario==='interaction'?'PC_INTERACTION_OWNER_UNAVAILABLE':'PC_APP_SESSION_UNAVAILABLE';
        if(scenario==='program-changed')program.materialScopeHash='b'.repeat(64);
        if(scenario==='expired')device.expiresAt=new Date(Date.now()-1).toISOString();
        if(scenario==='heartbeat'||heartbeatErrors[scenario]){
          if(heartbeatErrors[scenario])failure=undefined;
          tick();await new Promise(resolve=>setImmediate(resolve));failure=undefined;
        }
        return {accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false};},
      result:async()=>{if(retainedCases.includes(scenario))assert.ok(held,'원격 실패 보고 전에 보존해야 한다');return{accepted:true};}};
    try{
      await assert.rejects(runGenericActionJob({job,device,transport,store,allowLoopbackForTest:true,
        assertOwner:async()=>{if(failure)throw Error(failure);},
        assertLocalPreservationOwner:scenario==='missing-local-check'?undefined:async()=>{localChecks++;if(scenario==='local-owner-changed')throw Error('PC_SESSION_OWNER_CHANGED');},
        jobs:{event:async(_device,_job,event)=>{if(event==='heartbeat'&&heartbeatErrors[scenario])throw heartbeatErrors[scenario];return job;}},
        preserveSession:row=>{held=row;return pauses.retain(row);},
        openPage:async(_job,abort)=>{signal=abort;const context=await browser.newContext();live=await context.newPage();await live.goto(job.applicationUrl);
          return {page:live,interactiveWindow:{supported:true,hide:async()=>{hideCount++;if(scenario==='hide-failed')throw Error('HIDE_FAILED');
            if(scenario==='expired-during-hide')job.expiresAt=new Date(Date.now()-1).toISOString();}},close:()=>context.close()};},
      }),/PC_(?:APP_|INTERACTION_|NETWORK_|RESPONSE_)|abort/i);
      const retained=retainedCases.includes(scenario);
      assert.equal(pauses.occupied,retained,scenario);assert.equal(live.isClosed(),!retained,scenario);assert.equal(authorizations,1);
      assert.deepEqual(entries.get('generic-job-'+job.id).receipts,[original]);assert.equal(writes,0);
      assert.equal(signal.aborted,!!heartbeatErrors[scenario]&&!retained,scenario);
      if(retained){
        assert.ok(hideCount>0);assert.equal(localChecks,2);assert.equal(held.networkFenced,true);
        assert.equal(await live.inputValue('input'),material.text);assert.equal(await live.evaluate(()=>window.inputs),1);
        assert.equal(await live.evaluate(()=>fetch('/draft',{method:'POST',body:'{}'}).then(()=>false,()=>true)),true);
        await assert.rejects(pauses.inspect({device,job:{...job,state:'needs_review'},assertOwner:async()=>{throw Error('PC_APP_SESSION_UNAVAILABLE');}}),/SESSION_UNAVAILABLE/);
        assert.deepEqual(entries.get('generic-job-'+job.id).receipts,[original]);assert.equal(writes,0);
      }
    }finally{await pauses.close('test_finished');}
  }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('입력 뒤 ACK 전송 장애는 미저장 값을 보존하고 재개 점검에서 결과만 접수한다',async()=>{
  let writes=0,calls=0,available=false,live,held;
  const server=createServer((req,res)=>{if(req.method!=='GET')writes++;res.setHeader('content-type','text/html;charset=utf-8');
    res.end('<label>Name<input></label><script>window.inputs=0;document.querySelector("input").oninput=()=>window.inputs++;</script>');});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port,expiresAt=new Date(Date.now()+120000).toISOString();
  const device={ownerId:'7',deviceId:randomUUID(),expiresAt};
  const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,executionMode:'generic-action.v1',state:'observing',applicationUrl:origin+'/form',expiresAt,leaseToken:'a'.repeat(64)};
  const material={materialRef:'profile:name',kind:'profile',approved:true,ownerId:'7',jobId:job.id,revision:'1',text:'Synthetic',sha256:genericHash('Synthetic')};
  const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,materialScopeHash:'b'.repeat(64),allowedActions:['fill'],maxSteps:4,inputAuthorized:true,submissionAuthorized:false,approvedMaterials:[]};
  const entries=new Map(),store={read:async k=>structuredClone(entries.get(k)??null),write:async(k,v)=>entries.set(k,structuredClone(v))};
  const pauses=createGenericPausedSessions({store}),browser=await chromium.launch({headless:true});
  const transport={program:async()=>program,
    suggest:async(_d,_j,b)=>({contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:b.sequence,siteSessionId:b.siteSessionId,
      pageRevision:b.pageRevision,observationHash:genericDigest(b.elements),suggestion:{action:'fill',element_ref:b.elements[0].ref},inputAuthorized:false,submissionAuthorized:false}),
    resolve:async()=>material,authorize:async(_d,_j,b)=>({leaseId:randomUUID(),requestSha256:b.requestSha256,expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
    receipt:async(_d,_j,{receipt})=>{calls++;if(!available)throw Object.assign(Error('RESULT_UNAVAILABLE'),{status:503});
      return {accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false};},result:async()=>({accepted:true})};
  try{
    await assert.rejects(runGenericActionJob({job,device,transport,store,assertOwner:async()=>{},assertLocalPreservationOwner:async()=>{},allowLoopbackForTest:true,
      jobs:{event:async()=>job},preserveSession:r=>{held=r;return pauses.retain(r);},openPage:async()=>{const ctx=await browser.newContext();live=await ctx.newPage();await live.goto(job.applicationUrl);return{page:live,interactiveWindow:{supported:true,hide:async()=>{}},close:()=>ctx.close()};}}),/RESULT_UNAVAILABLE/);
    assert.equal(calls,3);assert.equal(await live.evaluate(()=>window.inputs),1);
    const original=structuredClone(entries.get('generic-job-'+job.id).receipts);available=true;
    const result=await pauses.inspect({device,job:{...job,state:'needs_review'},assertOwner:async()=>{},transport});
    assert.equal(calls,4);assert.equal(result.proof.verifiedOperations.length,1);assert.equal(writes,0);
    assert.equal(await live.evaluate(()=>window.inputs),1);assert.deepEqual(entries.get('generic-job-'+job.id).receipts,original);
    // 구버전은 ACK 뒤 로컬 칸 연결을 기록했으므로 같은 DOM의 확인 누락을 재현한다.
    held.coverage.state.fields[0].status='unprocessed';delete held.coverage.state.fields[0].materialRef;
    const checked=await pauses.inspect({device,job:{...job,state:'needs_review'},assertOwner:async()=>{},transport});
    assert.equal(held.journal.readOnlyReceiptRepairs.length,1);assert.equal(await live.evaluate(()=>window.inputs),1);
    const renewedUntil=new Date(Date.parse(expiresAt)+60000).toISOString();device.expiresAt=renewedUntil;
    const response={job:{...job,expiresAt:renewedUntil,leaseToken:'c'.repeat(64)},program:{...program,expiresAt:renewedUntil},
      resume:{id:checked.proof.resumeId,receiptsSha256:checked.proof.receiptsSha256,pageRevision:checked.proof.pageRevision,
        lastSequence:checked.proof.lastSequence,nextSequence:checked.proof.lastSequence+1}};
    await assert.rejects(pauses.take({device,job:{...job,state:'needs_review'},assertOwner:async()=>{},
      response:{...response,program:{...response.program,maxSteps:200}}}),/AUTHORIZATION_CHANGED/);
    const resumed=await pauses.take({device,job:{...job,state:'needs_review',expiresAt:renewedUntil},assertOwner:async()=>{},response});
    assert.equal(resumed.journal.approvalRenewals.length,1);assert.deepEqual(resumed.receipts,original);assert.equal(writes,0);
  }finally{await pauses.close('test_finished');await browser.close();await new Promise(r=>server.close(r));}
});

test('늦은 heartbeat 거절에도 원문·파일 ACK와 미저장 화면을 보존하고 실제 로그인 만료만 닫는다',{timeout:20000},async t=>{
  let tick;
  t.mock.method(globalThis,'setInterval',fn=>{tick=fn;return {};});
  t.mock.method(globalThis,'clearInterval',()=>{});
  let writes=0;const server=createServer((request,response)=>{if(request.method!=='GET')writes++;
    response.setHeader('content-type','text/html;charset=utf-8');response.end('<label>Name<input></label><label>자격증 증빙<input type="file" accept="application/pdf"></label><button type="button" onclick="window.deleted=true">Delete</button>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true}),bytes=Buffer.from('%PDF-1.4\nsynthetic document');
  try{for(const expired of [false,true]){
    const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
    const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'observing',executionMode:'generic-action.v1',applicationUrl:origin+'/form',expiresAt};
    const material={approved:true,ownerId:'7',jobId:job.id,materialRef:'name',revision:'1',kind:'profile',text:'Synthetic issuer',sha256:genericHash('Synthetic issuer')};
    const file={approved:true,ownerId:'7',jobId:job.id,materialRef:'file',revision:'1',kind:'file',purpose:'CERTIFICATE',sha256:genericHash(bytes),
      file:{name:'synthetic.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)}};
    const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
      materialScopeHash:'a'.repeat(64),allowedActions:['fill','upload','click'],maxSteps:10};
    const entries=new Map(),store={read:async key=>structuredClone(entries.get(key)??null),write:async(key,value)=>entries.set(key,structuredClone(value))};
    const pauses=createGenericPausedSessions({store}),ack=[];let live,authorizations=0,rejectPing,signal,enteredPing;
    const pingStarted=new Promise(resolve=>enteredPing=resolve),pendingPing=new Promise((_,reject)=>rejectPing=reject);
    const transport={program:async()=>program,suggest:async(_d,_j,body)=>{
      if(!expired&&body.sequence===3){tick();await pingStarted;}
      return {contractVersion:'web-action-suggestion.v1',jobId:job.id,
      sequence:body.sequence,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,observationHash:genericDigest(body.elements),
      inputAuthorized:false,submissionAuthorized:false,suggestion:{action:body.sequence===1?'fill':body.sequence===2?'upload':'click',
        element_ref:body.elements.find(e=>e.name===(body.sequence===1?'Name':body.sequence===2?'자격증 증빙':'Delete')).ref}};},
      resolve:async(_d,_j,body)=>body.action.action==='upload'?file:material,file:async()=>Buffer.from(bytes),
      authorize:async(_d,_j,body)=>{authorizations++;return {leaseId:randomUUID(),requestSha256:body.requestSha256,expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]};},
      receipt:async(_d,_j,{receipt})=>{ack.push(structuredClone(receipt));if(expired&&receipt.action==='upload')await live.evaluate(()=>{const e=document.createElement('input');e.type='password';document.body.append(e)});
        return{accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false};},
      result:async()=>{if(!expired){rejectPing(Error('INPUT_JOB_STATE_CHANGED'));await new Promise(resolve=>setImmediate(resolve));}return {accepted:true};}};
    try{
      await assert.rejects(runGenericActionJob({job,device,store,transport,assertOwner:async()=>{},allowLoopbackForTest:true,
        jobs:{event:async()=>{enteredPing();return pendingPing;}},preserveSession:row=>pauses.retain(row),openPage:async(_job,abort)=>{signal=abort;
          const context=await browser.newContext();live=await context.newPage();await live.goto(job.applicationUrl);return{page:live,close:()=>context.close()};}}),
        expired?/PC_LOGIN_EXPIRED/:/PC_GENERIC_COMMIT_OR_AUTH_BLOCKED/);
      assert.equal(ack.length,2);assert.equal(authorizations,2);assert.equal(writes,0);
      assert.deepEqual(entries.get('generic-job-'+job.id).receipts,ack);
      assert.equal(pauses.occupied,!expired);assert.equal(live.isClosed(),expired);
      if(!expired){
        assert.equal(signal.aborted,false);assert.equal(entries.get('generic-job-'+job.id).pause.browserPreserved,true);
        assert.equal(await live.evaluate(()=>window.deleted??false),false);assert.equal(await live.locator('input').first().inputValue(),material.text);
        const h=await live.locator('input[type=file]').elementHandle();assert.equal((await inspectGenericSelectedFiles(h))[0].sha256,file.sha256);await h.dispose();
        // 2026-11-13 사용자 결정(ADR-0171 후속): 연결 장애가 아닌 중단으로 보관한 창은 사람이 직접 저장·수정할 수 있게 요청을 막지 않는다.
        const before=writes;assert.equal(await live.evaluate(()=>fetch('/unexpected',{method:'POST',body:'manual'}).then(()=>false,()=>true)),false);
        writes=before;
      }
    }finally{await pauses.close('test_finished');}
  }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('동일 미저장 화면·원 ACK를 확인한 재개만 허용하고 완료 입력과 저장은 반복하지 않는다',async()=>{
  let writes=0,saved={name:'',email:''},mode='fail';
  const server=createServer((request,response)=>{
    if(request.method==='POST'){writes++;const chunks=[];request.on('data',part=>chunks.push(part));request.on('end',()=>{saved=JSON.parse(Buffer.concat(chunks));response.end('{}');});return;}
    response.setHeader('content-type','text/html;charset=utf-8');
    response.end(`<label>Name<input name="name" value="${saved.name}" required></label><label>Email<input name="email" value="${saved.email}" required></label>
      <button type="button" onclick="fetch('/draft',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(Object.fromEntries([...document.querySelectorAll('input')].map(e=>[e.name,e.value])))})">Save draft</button>
      <script>window.nameInputs=0;document.querySelector('[name=name]').addEventListener('input',()=>window.nameInputs++);</script>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port,expiresAt=new Date(Date.now()+120000).toISOString();
  const device={ownerId:'7',deviceId:randomUUID(),expiresAt},job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,
    executionMode:'generic-action.v1',state:'observing',applicationUrl:origin+'/form',expiresAt,leaseToken:'a'.repeat(64)};
  const materials=['name','email'].map((label,index)=>({materialRef:'profile:'+label,approved:true,kind:'profile',ownerId:'7',jobId:job.id,
    revision:'1',label,text:index?'synthetic@example.test':'Synthetic name',sha256:genericHash(index?'synthetic@example.test':'Synthetic name')}));
  const inventory=materials.map(({text,approved,ownerId,jobId,revision,...rest})=>rest);
  const program={id:randomUUID(),ownerId:'7',jobId:job.id,deviceId:device.deviceId,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
    materialScopeHash:'b'.repeat(64),allowedActions:['fill','click'],maxSteps:10,approvedMaterials:inventory};
  const entries=new Map(),store={read:async key=>structuredClone(entries.get(key)??null),write:async(key,value)=>entries.set(key,structuredClone(value))};
  const pauses=createGenericPausedSessions({store}),results=[],sequences=[];let opens=0,live,duplicateCheck=false;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const transport={program:async()=>program,
    suggest:async(_device,input,body)=>{sequences.push(body.sequence);const named=name=>body.elements.find(row=>row.name===name);
      let action;if(!named('Name').valuePresent)action={action:'fill',element_ref:named('Name').ref};
      else if(mode==='resume'&&!duplicateCheck){duplicateCheck=true;action={action:'fill',element_ref:named('Name').ref};}
      else if(!named('Email').valuePresent)action={action:'fill',element_ref:named('Email').ref};
      else action={action:'click',element_ref:named('Save draft').ref};
      return {contractVersion:'web-action-suggestion.v1',jobId:input.id,sequence:body.sequence,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,
        observationHash:genericDigest(body.elements),suggestion:action,inputAuthorized:false,submissionAuthorized:false,approvedMaterials:inventory};},
    resolve:async(_device,_job,body)=>{
      if(mode==='fail'&&body.sequence===2)throw Object.assign(Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'});
      return body.sequence<=3?materials[0]:materials[1];},
    authorize:async(_device,_job,body)=>({leaseId:randomUUID(),requestSha256:body.requestSha256,expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
    authorizeRequest:async(_device,_job,body)=>({leaseId:body.leaseId,...body.request,maxBytes:body.request.sizeBytes,count:1,proofSha256:body.proof.proofSha256,expiresAt:new Date(Date.now()+15000).toISOString()}),
    receipt:async(_device,_job,{receipt})=>({accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false}),
    result:async(_device,_job,result)=>{results.push(structuredClone(result));return{accepted:true};}};
  const args={job,device,store,transport,allowLoopbackForTest:true,assertOwner:async()=>{},assertLocalPreservationOwner:async()=>{},
    jobs:{event:async()=>({...job,state:'observing'})},preserveSession:row=>pauses.retain(row),
    openPage:async()=>{opens++;const context=await browser.newContext(),page=await context.newPage();await page.goto(job.applicationUrl);live=page;return{page,interactiveWindow:{supported:true,hide:async()=>{}},close:()=>context.close()};},
    openReadback:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(job.applicationUrl);
      return{page,audit:()=>({readOnly:true,allowedWriteRequests:0,blockedWriteRequests:0}),close:()=>context.close()};}};
  try{
    await assert.rejects(runGenericActionJob(args),/WEB_ACTION_MATERIAL_UNCERTAIN/);
    assert.equal(pauses.occupied,true);assert.equal(live.isClosed(),false);assert.equal(opens,1);assert.equal(writes,0);
    assert.equal(await live.inputValue('[name=name]'),materials[0].text);assert.equal(await live.evaluate(()=>window.nameInputs),1);
    // 보관한 창의 사람 요청은 막지 않는다(위와 같은 결정). 실행기가 보낸 쓰기는 없어야 한다.
    {const before=writes;assert.equal(await live.evaluate(()=>fetch('/manual-check',{method:'POST',body:JSON.stringify({name:'',email:''})}).then(()=>false,()=>true)),false);writes=before;}
    const pausedJob={...job,state:'needs_review'},owner=async()=>{};
    assert.equal((await pauses.status({device,job:pausedJob,assertOwner:owner})).available,true);
    await assert.rejects(pauses.inspect({device:{...device,ownerId:'8'},job:pausedJob,assertOwner:owner}),/PAUSED_SESSION_UNAVAILABLE/);
    const original=structuredClone(entries.get('generic-job-'+job.id).receipts);
    const prepared=await pauses.inspect({device,job:pausedJob,assertOwner:owner});assert.equal(prepared.proof.verifiedOperations.length,1);
    assert.equal(JSON.stringify(prepared.proof).includes(materials[0].text),false);
    await live.locator('[name=name]').evaluate(element=>{element.value='changed';});
    await assert.rejects(pauses.inspect({device,job:pausedJob,assertOwner:owner}),/RESUME_VALUE_CHANGED/);
    // 상태 불일치로 확인 상태가 내려간 작업은 값을 되돌려도 임의 복구하지 않는다.
    await pauses.close('test_conflict');assert.equal(live.isClosed(),true);
    assert.deepEqual(entries.get('generic-job-'+job.id).receipts,original);
    assert.equal(entries.get('generic-job-'+job.id).pause.browserPreserved,false);
    assert.equal((await pauses.status({device,job:pausedJob,assertOwner:owner})).available,false);

    // 별도 CPU 작업에서 정상 재개를 검증한다. 실제 사이트의 기존 작업은 재실행하지 않는다.
    const cleanJob={...job,id:randomUUID()},cleanProgram={...program,jobId:cleanJob.id};
    for(const material of materials)material.jobId=cleanJob.id;
    const cleanArgs={...args,job:cleanJob,transport:{...transport,program:async()=>cleanProgram}};
    await assert.rejects(runGenericActionJob(cleanArgs),/WEB_ACTION_MATERIAL_UNCERTAIN/);
    const cleanPaused={...cleanJob,state:'needs_review'},proof=(await pauses.inspect({device,job:cleanPaused,assertOwner:owner})).proof;
    const response={job:{...cleanJob,leaseToken:'c'.repeat(64)},program:cleanProgram,resume:{id:proof.resumeId,receiptsSha256:proof.receiptsSha256,pageRevision:proof.pageRevision,lastSequence:proof.lastSequence,nextSequence:proof.lastSequence+1}};
    await assert.rejects(pauses.take({device,job:cleanPaused,assertOwner:owner,response:{...response,program:{...cleanProgram,materialScopeHash:'e'.repeat(64)}}}),/RESUME_AUTHORIZATION_CHANGED/);
    const originalReceipt=structuredClone(entries.get('generic-job-'+cleanJob.id).receipts[0]);
    let resumed=await pauses.take({device,job:cleanPaused,assertOwner:owner,response});
    await assert.rejects(runGenericActionJob({...cleanArgs,job:resumed.job,resumeState:resumed,transport:{...cleanArgs.transport,
      program:async()=>{throw Object.assign(Error('PC_NETWORK_UNAVAILABLE'),{code:'PC_NETWORK_UNAVAILABLE',status:503});}}}),/PC_NETWORK_UNAVAILABLE/);
    assert.equal(pauses.occupied,true);assert.equal(live.isClosed(),false);assert.equal(writes,0);assert.equal(opens,2);
    assert.equal(await live.evaluate(()=>fetch('/draft',{method:'POST',body:'{}'}).then(()=>false,()=>true)),true);assert.equal(writes,0);
    const retried=(await pauses.inspect({device,job:cleanPaused,assertOwner:owner})).proof;
    assert.notEqual(retried.resumeId,proof.resumeId);
    resumed=await pauses.take({device,job:cleanPaused,assertOwner:owner,response:{...response,job:{...response.job,leaseToken:'d'.repeat(64)},
      resume:{...response.resume,id:retried.resumeId,pageRevision:retried.pageRevision}}});mode='resume';
    const result=await runGenericActionJob({...cleanArgs,job:resumed.job,resumeState:resumed});
    assert.equal(result.status,'save_requested_unverified');assert.equal(result.readback.status,'verified');
    assert.equal(writes,1);assert.equal(opens,2);assert.deepEqual(saved,{name:materials[0].text,email:materials[1].text});
    assert.deepEqual(sequences,[1,2,1,2,3,4,5]);
    const journal=entries.get('generic-job-'+cleanJob.id);assert.equal(journal.completedActionChecks.length,1);
    assert.equal(journal.completedActionChecks[0].writeDispatched,false);
    assert.equal(journal.completedActionChecks[0].operationId,originalReceipt.operationId);
    assert.equal(journal.receipts.length,3);assert.equal(journal.receipts.filter(row=>row.materialRef===materials[0].materialRef).length,1);
    assert.deepEqual(journal.receipts[0],originalReceipt);assert.equal(journal.pause.browserPreserved,false);
    assert.equal(JSON.stringify(journal).includes(materials[0].text),false);assert.equal(pauses.occupied,false);
  }finally{await pauses.close('test_finished');await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('검토 기한과 쓰기 권한이 만료돼도 미저장 화면은 보존하고 명시 앱 종료에서만 닫는다',async()=>{
  let clock=Date.now(),closed=0,cleaned=0;const entries=new Map(),expiresAt=new Date(clock+10000).toISOString();
  const device={ownerId:'7',deviceId:randomUUID(),expiresAt},job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'needs_review'};
  const store={write:async(key,value)=>entries.set(key,structuredClone(value))},pauses=createGenericPausedSessions({store,now:()=>clock,ttlMs:50});
  const receipt={operationId:'a'.repeat(64)},journal={receipts:[receipt]},row={job,device,program:{expiresAt},journal,receipts:[receipt],
    coverage:{close:async()=>{cleaned++;}},session:{page:{isClosed:()=>false},close:async()=>{closed++;}}};
  await pauses.retain(row);clock+=51;
  const held=await pauses.status({device,job,assertOwner:async()=>{}});
  assert.equal(held.available,true);assert.equal(held.browserPreserved,true);assert.equal(held.reviewExpired,true);
  assert.equal(held.resumeAuthorized,false);assert.equal(closed,0);assert.equal(cleaned,0);
  assert.deepEqual(entries.get('generic-job-'+job.id).receipts,[receipt]);
  assert.equal(entries.get('generic-job-'+job.id).pause.persisted,false);
  clock=Date.parse(expiresAt)+1;
  const expired=await pauses.status({device,job,assertOwner:async()=>{}});
  assert.equal(expired.available,false);assert.equal(expired.browserPreserved,true);assert.equal(expired.writeAuthorizationExpired,true);
  await assert.rejects(pauses.inspect({device,job,assertOwner:async()=>{}}),/RESUME_AUTHORIZATION_EXPIRED/);
  assert.equal(closed,0);assert.equal(cleaned,0);assert.equal(pauses.occupied,true);
  await pauses.close('app_stopped');
  assert.equal(closed,1);assert.equal(cleaned,1);assert.equal(entries.get('generic-job-'+job.id).pause.closedReason,'app_stopped');
});
test('사용자가 닫은 지원의 보관 화면만 닫고 다음 작업을 받을 수 있게 한다',async()=>{
  let closed=0;const entries=new Map(),expiresAt=new Date(Date.now()+60000).toISOString();
  const device={ownerId:'7',deviceId:randomUUID(),expiresAt},job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'needs_review'};
  const store={write:async(key,value)=>entries.set(key,structuredClone(value))},pauses=createGenericPausedSessions({store});
  const row={job,device,program:{expiresAt},journal:{receipts:[]},receipts:[],coverage:{close:async()=>{}},
    session:{page:{isClosed:()=>false},close:async()=>{closed++;}}};
  await pauses.retain(row);const assertOwner=async()=>{};
  // 중앙 상태가 닫힘이 아니거나, 다른 작업·다른 계정이면 보관 화면을 건드리지 않는다.
  assert.deepEqual(await pauses.discard({device,job,assertOwner}),{closed:false});
  assert.deepEqual(await pauses.discard({device,job:{...job,id:randomUUID(),state:'cancelled'},assertOwner}),{closed:false});
  assert.deepEqual(await pauses.discard({device,job:{...job,ownerId:'8',state:'cancelled'},assertOwner}),{closed:false});
  assert.equal(closed,0);assert.equal(pauses.occupied,true);
  // 그만두기·지원 완료 표시로 닫힌 작업이면 보관 화면을 닫는다.
  assert.deepEqual(await pauses.discard({device,job:{...job,state:'submitted'},assertOwner}),{closed:true});
  assert.equal(closed,1);assert.equal(pauses.occupied,false);
  assert.equal(entries.get('generic-job-'+job.id).pause.closedReason,'closed_by_user');
  assert.deepEqual(await pauses.discard({device,job:{...job,state:'cancelled'},assertOwner}),{closed:false});
});

test('선택 전 검색어 ACK는 값 변경으로 오인하지 않고 재개하되 선택 완료로 승격하지 않는다',{timeout:15000},async()=>{
  let writes=0;const server=createServer((request,response)=>{if(request.method!=='GET')writes++;
    response.setHeader('content-type','text/html;charset=utf-8');response.end(`<label>School<input role="combobox" aria-controls="options" oninput="window.inputs=(window.inputs??0)+1;document.getElementById('options').hidden=false" onclick="document.getElementById('options').hidden=false"></label>
      <div id="options" role="listbox" hidden><button type="button" role="option" onclick="document.querySelector('input').value=this.textContent;this.parentElement.hidden=true">Synthetic University</button></div>`);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
  const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'observing',executionMode:'generic-action.v1',applicationUrl:origin+'/form',expiresAt};
  const material={approved:true,ownerId:'7',jobId:job.id,materialRef:'profile:school',kind:'profile',revision:'1',text:'Synthetic University',sha256:genericHash('Synthetic University')};
  const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
    materialScopeHash:'a'.repeat(64),allowedActions:['fill','select','done'],maxSteps:10};
  const entries=new Map(),store={write:async(key,value)=>entries.set(key,structuredClone(value)),read:async key=>structuredClone(entries.get(key)??null)};
  const pauses=createGenericPausedSessions({store});let live,phase='query',lastProgress;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const transport={program:async()=>program,suggest:async(_d,_j,body)=>{lastProgress=JSON.parse(body.history[0]);
    const done=phase==='select'&&body.sequence===4;
    return{contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:body.sequence,siteSessionId:body.siteSessionId,
      pageRevision:body.pageRevision,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
      suggestion:{action:done?'done':phase==='select'?'select':'fill',element_ref:done?null:body.elements.find(row=>row.name===(body.sequence===2?'Synthetic University':'School')).ref}};},
    resolve:async()=>material,authorize:async(_d,_j,body)=>({leaseId:randomUUID(),requestSha256:body.requestSha256,expiresAt,requests:[]}),
    receipt:async(_d,_j,{receipt})=>({accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false}),
    result:async()=>({accepted:true})};
  const args={job,device,store,transport,assertOwner:async()=>{},allowLoopbackForTest:true,jobs:{event:async()=>({...job,state:'observing'})},
    preserveSession:row=>pauses.retain(row),openPage:async()=>{const context=await browser.newContext();live=await context.newPage();await live.goto(job.applicationUrl);
      return{page:live,close:()=>context.close()};}};
  try{
    await assert.rejects(runGenericActionJob(args),/NOT_FILLABLE/);
    const paused={...job,state:'needs_review'},owner=async()=>{},journal=entries.get('generic-job-'+job.id),original=structuredClone(journal.receipts);
    assert.equal(journal.completion.coverage.existingUnverifiedFields,1);assert.equal(journal.completion.coverage.confirmedFields,0);
    assert.equal(lastProgress.fields[0].selection_pending,true);assert.equal(await live.evaluate(()=>window.inputs),1);
    const proof=(await pauses.inspect({device,job:paused,assertOwner:owner})).proof;
    assert.equal(proof.verifiedOperations.length,1);assert.equal(entries.get('generic-job-'+job.id).pause.pendingSelectionOperations.length,1);
    await live.locator('input').evaluate(element=>element.value='Changed query');
    await assert.rejects(pauses.inspect({device,job:paused,assertOwner:owner}),/RESUME_VALUE_CHANGED/);
    // 같은 시험 검색어로 돌려놓더라도 선택 완료가 아니며, 다음 동작은 원문 재입력이 아닌 옵션 선택이다.
    await live.locator('input').evaluate(element=>element.value='Synthetic University');
    const latest=(await pauses.inspect({device,job:paused,assertOwner:owner})).proof;
    const resumed=await pauses.take({device,job:paused,assertOwner:owner,response:{job:{...job,leaseToken:'b'.repeat(64)},program,
      resume:{id:latest.resumeId,receiptsSha256:latest.receiptsSha256,pageRevision:latest.pageRevision,lastSequence:latest.lastSequence,nextSequence:latest.lastSequence+1}}});
    phase='select';const result=await runGenericActionJob({...args,job:resumed.job,resumeState:resumed});
    assert.equal(result.status,'model_stopped_unverified');assert.equal(writes,0);assert.equal(await live.evaluate(()=>window.inputs),1);
    const after=entries.get('generic-job-'+job.id);assert.deepEqual(after.receipts[0],original[0]);assert.equal(after.receipts[1].selection.labelVerified,true);
    assert.equal(after.completion.coverage.confirmedFields,1);assert.equal(after.completion.coverage.existingUnverifiedFields,0);
    assert.equal(after.receipts.length,2);
  }finally{await pauses.close('test_finished');await browser.close();await new Promise(resolve=>server.close(resolve));}
});
