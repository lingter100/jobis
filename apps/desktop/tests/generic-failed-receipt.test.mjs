import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {runGenericActionJob,genericActionFailureCode} from '../src/generic-action-runner.mjs';
import {genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('실패 영수증은 중단 결과 전에 전달하고 사이트 동작은 반복하지 않는다',async t=>{
 let writes=0;
 const server=createServer((req,res)=>{if(req.method!=='GET')writes++;res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(`<button type="button" onclick="window.clicks=(window.clicks||0)+1;fetch('/unknown',{method:'POST',body:'not-approved'}).catch(()=>{})">항목 열기</button>`);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{
  for(const rejectAck of [false,true])await t.test(rejectAck?'ACK 거절과 원래 실패를 구분':'부정 결과를 중앙에 확인',async()=>{
   const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
   const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,applicationUrl:origin,expiresAt,state:'observing',executionMode:'generic-action.v1'};
   const program={id:randomUUID(),jobId:job.id,ownerId:'7',deviceId:device.deviceId,origin,expiresAt,maxSteps:3,
    allowedActions:['click'],approvedMaterials:[],inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64)};
   const entries=new Map(),calls=[];let suggests=0,clicks=0,reported;
   const args={job,device,assertOwner:async()=>{},allowLoopbackForTest:true,
    store:{read:async k=>entries.get(k),write:async(k,v)=>entries.set(k,structuredClone(v))},
    jobs:{event:async()=>({...job})},
    openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(origin);
     return{page,close:async()=>{clicks=await page.evaluate(()=>window.clicks||0);await context.close();}};},
    transport:{program:async()=>program,
     suggest:async(_d,_j,b)=>{suggests++;return{contractVersion:'web-action-suggestion.v1',jobId:job.id,
      siteSessionId:b.siteSessionId,pageRevision:b.pageRevision,sequence:b.sequence,observationHash:genericDigest(b.elements),
      suggestion:{action:'click',element_ref:b.elements.find(e=>e.name==='항목 열기').ref},inputAuthorized:false,submissionAuthorized:false};},
     authorize:async(_d,_j,b)=>({leaseId:randomUUID(),requestSha256:genericPlanDigest(b.plan),expiresAt:new Date(Date.now()+20000).toISOString(),requests:[]}),
     receipt:async(_d,_j,b)=>{calls.push('receipt');assert.equal(b.receipt.status,'needs_review');
      if(rejectAck)throw Object.assign(Error('PRIVATE_RESPONSE'),{code:'WEB_ACTION_RECEIPT_INVALID',status:422});
      return{accepted:true,operationId:b.receipt.operationId,receiptSha256:genericPlanDigest(b.receipt),persisted:false,submissionAuthorized:false};},
     result:async(_d,_j,b)=>{calls.push('result');reported=b;return{accepted:true};},
    }};
   await assert.rejects(runGenericActionJob(args),error=>{assert.match(error.message,/PC_GENERIC_REQUEST/);return true;});
   assert.equal(suggests,1);assert.equal(clicks,1);assert.equal(writes,0);assert.deepEqual(calls,['receipt','result']);
   const journal=entries.get('generic-job-'+job.id);assert.equal(reported.receipts.length,1);
   assert.equal(reported.errorCode,journal.errorCode);assert.notEqual(journal.errorCode,'WEB_ACTION_RECEIPT_INVALID');
   assert.equal(journal.acknowledgedOperations?.length??0,rejectAck?0:1);
   if(rejectAck)assert.deepEqual(journal.receiptReportFailure,{errorCode:'WEB_ACTION_RECEIPT_INVALID',status:422});
   assert.equal(JSON.stringify(journal).includes('PRIVATE_RESPONSE'),false);
  });
 }finally{await browser.close();await new Promise(r=>server.close(r));}
});

test('중앙 작업 상태 충돌 원인을 일반 실행 오류로 숨기지 않는다',()=>{
 assert.equal(genericActionFailureCode({code:'INPUT_JOB_STATE_CHANGED'}),'PC_INPUT_JOB_STATE_CHANGED');
});
