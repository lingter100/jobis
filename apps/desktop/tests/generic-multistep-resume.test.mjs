import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericPausedSessions} from '../src/generic-paused-session.mjs';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {genericHash,genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('숨은 이전 단계의 원 DOM·선택값·파일 bytes를 다시 읽고 재입력 없이 같은 작업을 잇는다',{timeout:20000},async()=>{
  let siteWrites=0;const server=createServer((request,response)=>{if(request.method!=='GET')siteWrites++;
    response.setHeader('content-type','text/html;charset=utf-8');response.end(`<script>window.changes={};document.addEventListener('input',event=>window.changes[event.target.name]=(window.changes[event.target.name]??0)+1)</script>
      <fieldset id="first"><legend>Step one</legend><label>Name<input name="name"></label><label>Degree<select name="degree"><option value=""></option><option value="b">Bachelor</option></select></label>
      <label>자격증 증빙<input type="file" name="file" accept="application/pdf"></label></fieldset>
      <fieldset id="second" hidden><legend>Step two</legend><label>Email<input name="email" required></label></fieldset>
      <button type="button" onclick="window.nextClicks=(window.nextClicks??0)+1;first.hidden=true;second.hidden=false;this.hidden=true;location.hash='step=2'">Next</button>`);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const expiresAt=new Date(Date.now()+120000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
  const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,executionMode:'generic-action.v1',state:'observing',applicationUrl:origin+'/form',expiresAt};
  const common={approved:true,ownerId:'7',jobId:job.id,revision:'1'},bytes=Buffer.from('%PDF-1.7 synthetic retained file');
  const materials=['Synthetic Name','Bachelor','synthetic@example.test'].map((text,index)=>({...common,kind:'profile',materialRef:'profile:'+index,text,sha256:genericHash(text)}));
  const file={...common,kind:'file',materialRef:'file:cert',purpose:'CERTIFICATE',sha256:genericHash(bytes),
    file:{name:'evidence.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)}};
  const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
    materialScopeHash:'a'.repeat(64),allowedActions:['fill','select','upload','click','done'],maxSteps:12,
    approvedMaterials:[...materials,file].map(({text,file,approved,...metadata})=>metadata)};
  const entries=new Map(),store={write:async(key,value)=>entries.set(key,structuredClone(value)),read:async key=>structuredClone(entries.get(key)??null)};
  const pauses=createGenericPausedSessions({store});let page,mode='fail',lastLabel,opens=0,loads=0;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const transport={program:async()=>program,
    suggest:async(_d,_j,body)=>{const [action,label]=body.sequence===1?['fill','Name']:body.sequence===2?['select','Degree']:
      body.sequence===3?['upload','자격증 증빙']:body.sequence===4?['click','Next']:body.sequence===7?['done',null]:['fill','Email'];lastLabel=label;
      return{contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:body.sequence,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,
        observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
        suggestion:{action,element_ref:label?body.elements.find(row=>row.name===label).ref:null}};},
    resolve:async()=>{if(lastLabel==='Email'&&mode==='fail')throw Object.assign(Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'});
      return lastLabel==='Name'?materials[0]:lastLabel==='Degree'?materials[1]:lastLabel==='Email'?materials[2]:file;},
    file:async()=>{loads++;return Buffer.from(bytes);},
    authorize:async(_d,_j,body)=>({leaseId:randomUUID(),requestSha256:body.requestSha256,expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
    receipt:async(_d,_j,{receipt})=>({accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false}),
    result:async()=>({accepted:true})};
  const args={job,device,store,transport,assertOwner:async()=>{},allowLoopbackForTest:true,jobs:{event:async()=>({...job,state:'observing'})},
    preserveSession:row=>pauses.retain(row),openPage:async()=>{opens++;const context=await browser.newContext();page=await context.newPage();await page.goto(job.applicationUrl);
      return{page,close:async()=>{entries.set('actualChanges',await page.evaluate(()=>window.changes));await context.close();}};}};
  try{
    await assert.rejects(runGenericActionJob(args),/WEB_ACTION_MATERIAL_UNCERTAIN/);
    const pausedJob={...job,state:'needs_review'},inspect=()=>pauses.inspect({device,job:pausedJob,assertOwner:async()=>{}});
    const original=structuredClone(entries.get('generic-job-'+job.id).receipts);
    assert.equal(original.length,4);assert.equal(loads,1);assert.equal(await page.locator('#first').isVisible(),false);
    const prepared=await inspect();assert.equal(prepared.proof.verifiedOperations.length,3);
    const checked=entries.get('generic-job-'+job.id).pause.retainedFieldChecks;
    assert.equal(checked.length,3);assert.equal(checked.filter(row=>row.fileBytesVerified).length,1);
    assert.ok(checked.every(row=>row.verification==='same_session_retained_dom'&&row.persisted===false));
    assert.equal(JSON.stringify(prepared.proof).includes(materials[0].text),false);
    // 실제 숨은 값/파일 변경과 동일 문자열의 교체 노드는 원 영수증만으로 통과시키지 않는다.
    await page.locator('[name=name]').evaluate(element=>element.value='Changed');await assert.rejects(inspect(),/RESUME_VALUE_CHANGED/);
    await page.locator('[name=name]').evaluate((element,text)=>element.value=text,materials[0].text);
    await page.locator('[name=file]').evaluate(element=>{window.originalFile=element.files[0];const transfer=new DataTransfer();
      transfer.items.add(new File([new Uint8Array(element.files[0].size)],element.files[0].name,{type:element.files[0].type}));element.files=transfer.files;});
    await assert.rejects(inspect(),/RESUME_FILE_CHANGED/);
    await page.locator('[name=file]').evaluate(element=>{const transfer=new DataTransfer();transfer.items.add(window.originalFile);element.files=transfer.files;});
    await page.locator('[name=name]').evaluate(element=>{window.originalNameNode=element;const clone=element.cloneNode();clone.value=element.value;element.replaceWith(clone);});
    await assert.rejects(inspect(),/RESUME_VALUE_CHANGED/);
    await page.locator('[name=name]').evaluate(element=>element.replaceWith(window.originalNameNode));
    const proof=(await inspect()).proof;
    const resumed=await pauses.take({device,job:pausedJob,assertOwner:async()=>{},response:{job:{...job,leaseToken:'b'.repeat(64)},program,
      resume:{id:proof.resumeId,receiptsSha256:proof.receiptsSha256,pageRevision:proof.pageRevision,lastSequence:proof.lastSequence,nextSequence:proof.lastSequence+1}}});
    mode='resume';assert.equal((await runGenericActionJob({...args,job:resumed.job,resumeState:resumed})).status,'model_stopped_unverified');
    const after=entries.get('generic-job-'+job.id);assert.deepEqual(after.receipts.slice(0,4),original);assert.equal(after.receipts.length,5);
    const changes=page.isClosed()?entries.get('actualChanges'):await page.evaluate(()=>window.changes);
    assert.deepEqual(changes,{name:1,degree:1,file:1,email:1});assert.equal(opens,1);assert.equal(loads,1);assert.equal(siteWrites,0);
  }finally{await pauses.close('test_finished');await browser.close();await new Promise(resolve=>server.close(resolve));}
});
