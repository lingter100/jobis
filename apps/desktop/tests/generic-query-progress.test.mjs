import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {genericDigest,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {genericProgressHistory,genericVerifiedQuery} from '../src/generic-action-progress.mjs';

test('승인 ACK와 현재 원문이 같은 검색어만 마스킹하고 선택 완료로 세지 않는다',()=>{
  const text='Approved synthetic query',sha256=genericHash(text),stateSha256=genericDigest(text);
  const field={fieldKey:'field',elementRef:'e0',status:'existing_unverified',operationId:'op',materialRef:'p'};
  const receipt={operationId:'op',action:'fill',materialRef:'p',sourceSha256:sha256,verified:true,status:'input_verified',afterStateSha256:stateSha256};
  const elements=Array.from({length:256},(_,i)=>({ref:'e'+i,tag:'input',role:i?'':'combobox',type:'text',name:'Field '+i,context:'Group',stateSha256}));
  const fields=[field,...elements.slice(1).map(element=>({fieldKey:element.ref,elementRef:element.ref,status:'confirmed'}))];
  const coverage={field:(_snapshot,ref)=>fields.find(row=>row.elementRef===ref),state:{fields},currentFields:()=>fields,scope:()=>null,
    summary:()=>({observedFields:256,confirmedFields:255,unprocessedFields:0,ambiguousFields:0,existingUnverifiedFields:1,unavailableFields:0,overflow:false})};
  const args={coverage,snapshot:{observation:{elements},targets:new Map(elements.map(element=>[element.ref,{meta:{...element,state:text}}]))},
    ref:'e0',receipts:[receipt],acknowledged:['op'],expectations:[{operationId:'op',fieldKey:'field',materialRef:'p',sourceSha256:sha256,sourceRevision:'r1',stateSha256}],
    knownMaterials:new Map([['p',{approved:true,revision:'r1',text,sha256}]]),approvedMaterials:[{materialRef:'p',sha256}]};
  assert.equal(genericVerifiedQuery(args),receipt);
  const history=genericProgressHistory(args),progress=JSON.parse(history);
  assert.ok(history.length<=2000);assert.equal(progress.verified_query_ref_mask,'1'+'0'.repeat(255));
  assert.equal(progress.confirmed_ref_mask,'0'+'1'.repeat(255));assert.equal(progress.fields[0].selection_pending,true);
  assert.equal(genericVerifiedQuery({...args,acknowledged:[]}),null);
  assert.equal(JSON.parse(genericProgressHistory({...args,receipts:[]})).verified_query_ref_mask,undefined);
  assert.equal(genericVerifiedQuery({...args,expectations:[{...args.expectations[0],fieldKey:'different-field'}]}),null);
  assert.equal(genericVerifiedQuery({...args,knownMaterials:new Map([['p',{...args.knownMaterials.get('p'),revision:'r2'}]])}),null);
  assert.equal(genericVerifiedQuery({...args,approvedMaterials:[]}),null);
  args.snapshot.targets.get('e0').meta.state='Different query';assert.equal(genericVerifiedQuery(args),null);
});

test('같은 검색어 반복은 새 입력·영수증 없이 중단하며 옵션 선택은 계속 허용한다',{timeout:20000},async()=>{
  let siteWrites=0;const server=createServer((request,response)=>{
    if(request.method!=='GET')siteWrites++;
    response.setHeader('content-type','text/html;charset=utf-8');response.end(`<label>School<input role="combobox" aria-controls="options" ${request.url==='/prefilled'?'value="Synthetic University"':''} oninput="window.inputs=(window.inputs??0)+1;document.getElementById('options').hidden=false" onclick="document.getElementById('options').hidden=false"></label>
      <div id="options" role="listbox" hidden><button type="button" role="option" onclick="window.selections=(window.selections??0)+1;document.querySelector('input').value=this.textContent;this.parentElement.hidden=true">Synthetic University</button></div>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{for(const mode of ['loop','select','prefilled']){
    const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
    const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'observing',executionMode:'generic-action.v1',applicationUrl:origin+(mode==='prefilled'?'/prefilled':'/form'),expiresAt};
    const material={approved:true,ownerId:'7',jobId:job.id,materialRef:'profile:school',kind:'profile',revision:'1',text:'Synthetic University',sha256:genericHash('Synthetic University')};
    const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
      materialScopeHash:'a'.repeat(64),allowedActions:['fill','select','done'],maxSteps:12,approvedMaterials:[{materialRef:material.materialRef,kind:'profile',sha256:material.sha256}]};
    const entries=new Map(),requests=[];let authorizes=0,inputs=0,selections=0;
    const transport={program:async()=>program,suggest:async(_d,_j,body)=>{requests.push(structuredClone(body));
      const action=mode==='select'&&body.sequence===3?'select':mode==='select'&&body.sequence===4?'done':'fill';
      return{contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:body.sequence,siteSessionId:body.siteSessionId,
        pageRevision:body.pageRevision,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
        suggestion:{action,element_ref:action==='done'?null:body.elements.find(row=>row.name==='School').ref}};},
      resolve:async()=>material,authorize:async(_d,_j,body)=>{authorizes++;return{leaseId:randomUUID(),requestSha256:body.requestSha256,expiresAt,requests:[]};},
      receipt:async(_d,_j,{receipt})=>({accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false}),
      result:async()=>({accepted:true})};
    const args={job,device,transport,assertOwner:async()=>{},allowLoopbackForTest:true,jobs:{event:async()=>({...job,state:'observing'})},
      store:{write:async(key,value)=>entries.set(key,structuredClone(value)),read:async key=>structuredClone(entries.get(key)??null)},
      openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(job.applicationUrl);
        return{page,close:async()=>{({inputs,selections}=await page.evaluate(()=>({inputs:window.inputs??0,selections:window.selections??0})));await context.close();}};}};
    if(mode!=='select')await assert.rejects(runGenericActionJob(args),/PC_GENERIC_QUERY_SELECTION_LOOP/);
    else assert.equal((await runGenericActionJob(args)).status,'model_stopped_unverified');
    const journal=entries.get('generic-job-'+job.id);
    assert.equal(inputs,mode==='prefilled'?0:1);assert.equal(requests.length,4);assert.equal(authorizes,mode==='select'?2:1);
    assert.equal(journal.receipts.length,mode==='select'?2:1);assert.equal(selections,mode==='select'?1:0);
    assert.equal(journal.completedActionChecks.length,mode==='select'?1:2);
    assert.ok(journal.completedActionChecks.every(row=>row.querySelectionPending&&row.writeDispatched===false));
    assert.equal(journal.completion.coverage.confirmedFields,mode==='select'?1:0);
    assert.equal(journal.completion.coverage.existingUnverifiedFields,mode==='select'?0:1);
    if(mode==='prefilled'){assert.equal(journal.receipts[0].alreadyMatched,true);assert.equal(journal.receipts[0].writeAttempted,false);}
    const progress=JSON.parse(requests[1].history[0]),index=requests[1].elements.findIndex(row=>row.name==='School');
    assert.equal(progress.verified_query_ref_mask[index],'1');assert.equal(progress.confirmed_ref_mask[index],'0');
    assert.equal(JSON.parse(requests[0].history[0]).verified_query_ref_mask,undefined);
  }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
  assert.equal(siteWrites,0);
});
