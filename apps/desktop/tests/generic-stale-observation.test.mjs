import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';

// 실행권을 받은 직후 화면이 바뀌면 시작하지 않은 동작의 영수증을 중앙에 보내고 다시 관찰한다(2026-11-15). 계속 바뀌면 입력 없이 멈춘다.
test('실행권 전후의 화면 변경은 재관찰하고 계속 변하면 입력 없이 중단한다',{timeout:20000},async()=>{
  const server=createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<label>Name<input></label><button onclick="window.clicks=(window.clicks??0)+1">Open details</button>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
  try{for(const mode of ['once','unstable','after_authorization']){
    const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
    const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'observing',executionMode:'generic-action.v1',applicationUrl:origin,expiresAt};
    const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64),allowedActions:['click','needs_user_input'],maxSteps:8};
    let page,suggestions=0,authorizations=0;const entries=new Map(),receipts=[];
    const mutate=()=>mode==='unstable'?page.getByRole('button').evaluate(e=>e.textContent+=' updated'):
      page.locator('label').evaluate(e=>e.firstChild.textContent+=' updated');
    const transport={program:async()=>program,suggest:async(_d,_j,body)=>{
      suggestions++;if(mode==='unstable'||mode==='once'&&suggestions===1)await mutate();
      const stop=mode==='once'&&suggestions===3;
      return{contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:body.sequence,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
        suggestion:{action:stop?'needs_user_input':'click',element_ref:stop?null:body.elements.find(e=>e.tag==='button').ref}};
    },authorize:async(_d,_j,body)=>{authorizations++;if(mode==='after_authorization')await mutate();return{leaseId:randomUUID(),requestSha256:body.requestSha256,expiresAt,requests:[]};},
      receipt:async(_d,_j,{receipt})=>{receipts.push(receipt);return{accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false};},result:async()=>({accepted:true})};
    const run=runGenericActionJob({job,device,transport,store:{read:async key=>entries.get(key)??null,write:async(key,value)=>entries.set(key,structuredClone(value))},assertOwner:async()=>{},allowLoopbackForTest:true,
      jobs:{event:async()=>({...job,state:'observing'})},openPage:async()=>{const context=await browser.newContext();page=await context.newPage();await page.goto(origin);return{page,close:()=>context.close()};},preserveSession:async()=>true});
    if(mode==='once')assert.equal((await run).status,'needs_user_input');else await assert.rejects(run,/PC_GENERIC_PAGE_UNSTABLE/);
    const journal=entries.get('generic-job-'+job.id);
    assert.equal(authorizations,mode==='unstable'?0:mode==='once'?1:4);assert.equal(await page.evaluate(()=>window.clicks??0),mode==='once'?1:0);
    assert.equal(journal.staleObservationRetries?.length??0,mode==='once'?1:3);
    assert.equal(receipts.filter(r=>r.action==='click'&&r.status!=='needs_review').length,mode==='once'?1:0);
    // 실행권 뒤에 바뀐 경우: 쓰지 않은 실패 영수증만 중앙에 전달한다.
    assert.deepEqual(receipts.filter(r=>r.status==='needs_review').map(r=>[r.errorCode,r.writeAttempted]),
      mode==='after_authorization'?Array(4).fill(['PC_GENERIC_PAGE_CHANGED',false]):[]);
    await page.context().close();
  }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
