import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {createGenericPausedSessions} from '../src/generic-paused-session.mjs';
import {genericHash,genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('입력 중 승인 만료는 쓰기를 막고 화면만 보존하며 계정 변경·기기 만료·취소에는 보존하지 않는다',async t=>{
  let writes=0,tick;
  t.mock.method(globalThis,'setInterval',fn=>{tick=fn;return {};});
  t.mock.method(globalThis,'clearInterval',()=>{});
  const server=createServer((req,res)=>{if(req.method!=='GET')writes++;
    res.setHeader('content-type','text/html;charset=utf-8');
    res.end('<label>Name<input></label><script>window.inputs=0;document.querySelector("input").oninput=()=>window.inputs++;</script>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true}),origin='http://127.0.0.1:'+server.address().port;
  try{for(const mode of ['approval','heartbeat','account','device','cancel']){
    const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
    const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'observing',executionMode:'generic-action.v1',applicationUrl:origin+'/form',expiresAt};
    const material={approved:true,ownerId:'7',jobId:job.id,materialRef:'name',revision:'1',kind:'profile',text:'Synthetic',sha256:genericHash('Synthetic')};
    const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
      materialScopeHash:'a'.repeat(64),allowedActions:['fill'],maxSteps:10};
    const entries=new Map(),store={read:async key=>structuredClone(entries.get(key)??null),write:async(key,row)=>entries.set(key,structuredClone(row))};
    const pauses=createGenericPausedSessions({store}),controller=new AbortController();let live,acks=0,authorizations=0,accountChanged=false;
    const transport={program:async()=>program,suggest:async(_d,_j,b)=>({contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:b.sequence,
      siteSessionId:b.siteSessionId,pageRevision:b.pageRevision,observationHash:genericDigest(b.elements),inputAuthorized:false,submissionAuthorized:false,
      suggestion:{action:'fill',element_ref:b.elements[0].ref}}),resolve:async()=>material,
      authorize:async(_d,_j,b)=>{authorizations++;return{leaseId:randomUUID(),requestSha256:b.requestSha256,expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]};},
      receipt:async(_d,_j,{receipt})=>{
        acks++;job.expiresAt=new Date(Date.now()-1).toISOString();
        if(mode==='device')device.expiresAt=job.expiresAt;
        if(mode==='account')accountChanged=true;
        if(mode==='cancel')controller.abort();
        if(mode==='heartbeat'){tick();await new Promise(resolve=>setImmediate(resolve));}
        return{accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false};
      },result:async()=>({accepted:true})};
    try{
      await assert.rejects(runGenericActionJob({job,device,transport,store,signal:controller.signal,allowLoopbackForTest:true,
        assertOwner:async()=>{},assertPreservationOwner:async()=>{if(accountChanged)throw Error('PC_APP_ACCOUNT_CHANGED');},
        jobs:{event:async()=>job},preserveSession:row=>pauses.retain(row),openPage:async()=>{
          const context=await browser.newContext();live=await context.newPage();await live.goto(job.applicationUrl);return{page:live,close:()=>context.close()};}}));
      const preserved=['approval','heartbeat'].includes(mode);
      assert.equal(acks,1,mode);assert.equal(authorizations,1,mode);assert.equal(writes,0,mode);
      assert.equal(pauses.occupied,preserved,mode);assert.equal(live.isClosed(),!preserved,mode);
      assert.equal(entries.get('generic-job-'+job.id).receipts.length,1,mode);
      if(preserved){
        assert.equal(controller.signal.aborted,false,mode);
        assert.equal(await live.locator('input').inputValue(),material.text,mode);
        assert.equal(await live.evaluate(()=>window.inputs),1,mode);
        assert.equal(await live.evaluate(()=>fetch('/save',{method:'POST',body:'blocked'}).then(()=>false,()=>true)),true,mode);
        const status=await pauses.status({device,job:{...job,state:'needs_review'},assertOwner:async()=>{}});
        assert.equal(status.browserPreserved,true);assert.equal(status.writeAuthorizationExpired,true);assert.equal(status.available,false);
      }
    }finally{await pauses.close('test_finished');}
  }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
