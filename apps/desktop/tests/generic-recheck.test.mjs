import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { runGenericRecheckCycle } from '../src/generic-recheck-runner.mjs';
import { genericHash,genericDigest } from '../src/generic-action-policy.mjs';

test('별도 재조회가 원래 입력 기록을 보존하고 응답 유실 재시작에도 GET·입력을 반복하지 않는다',async()=>{
  let gets=0,writes=0,opens=0,claims=0,checks=0,deliveries=0;
  const server=createServer((request,response)=>{if(request.method==='GET')gets++;else writes++;
    response.setHeader('Content-Type','text/html;charset=utf-8');response.end('<label>Name<input value="Saved original"></label>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const device={deviceId:randomUUID(),ownerId:'100',expiresAt:new Date(Date.now()+60000).toISOString()};
  const job={id:randomUUID(),jobId:randomUUID(),programId:randomUUID(),ownerId:device.ownerId,deviceId:device.deviceId,
    state:'running',readOnly:true,origin,applicationUrl:origin+'/form',snapshotHash:'a'.repeat(64),leaseToken:'b'.repeat(64),expiresAt:device.expiresAt,
    expected:[{operationId:genericHash('operation'),elementRef:'e0',materialRef:'profile/name',sourceSha256:genericHash('Saved original'),kind:'field'}]};
  const original={schema:'generic-action-job.v1',ownerId:device.ownerId,deviceId:device.deviceId,jobId:job.jobId,programId:job.programId,
    phase:'needs_review',receipts:[{...job.expected[0],verified:true}],readbackExpectations:[{...job.expected[0],pageUrl:job.applicationUrl,
      surface:{tag:'input',type:'text',role:'',name:'Name',context:''},stateSha256:genericDigest('Saved original')}]};
  const originalText=JSON.stringify(original),rows=new Map([['generic-job-'+job.jobId,original]]),bodies=[];
  const store={read:async key=>structuredClone(rows.get(key)??null),write:async(key,value)=>{assert.notEqual(key,'generic-job-'+job.jobId);rows.set(key,structuredClone(value));}};
  const client={claim:async()=>{claims++;return {recheck:job};},check:async()=>{checks++;return {id:job.id,jobId:job.jobId,state:'running',readOnly:true};},
    result:async(_device,id,body)=>{bodies.push(structuredClone(body));deliveries++;if(deliveries===1)throw Error('simulated lost acknowledgement');
      return {id,jobId:job.jobId,state:body.errorCode?'needs_review':'readback_verified',readOnly:true};}};
  const args={device,client,store,signal:new AbortController().signal,assertOwner:async()=>{},allowLoopbackForTest:true,
    openReadback:async()=>{opens++;const fresh=await browser.newContext(),page=await fresh.newPage();
      return {page,freshContext:true,audit:()=>({readOnly:true,allowedWriteRequests:0}),close:()=>fresh.close()};}};
  try{
    await assert.rejects(runGenericRecheckCycle(args),/lost acknowledgement/);
    assert.equal(opens,1);assert.equal(gets,1);assert.equal(writes,0);assert.ok(checks>=3);
    assert.equal(rows.get('generic-recheck-pending').phase,'result_pending');
    assert.equal(await runGenericRecheckCycle(args),true);assert.equal(opens,1);assert.equal(gets,1);assert.equal(claims,1);assert.equal(writes,0);
    assert.deepEqual(bodies[0],bodies[1]);assert.equal(bodies[1].readback.fields[0].status,'exact_match');
    assert.equal(rows.get('generic-recheck-'+job.id).phase,'finished');assert.equal(rows.get('generic-recheck-'+job.id).leaseToken,undefined);
    assert.equal(JSON.stringify(rows.get('generic-job-'+job.jobId)),originalText);
    const bad={...job,id:randomUUID(),expected:[{...job.expected[0],sourceSha256:'f'.repeat(64)}]};client.claim=async()=>({recheck:bad});
    client.check=async()=>({id:bad.id,jobId:bad.jobId,state:'running',readOnly:true});
    assert.equal(await runGenericRecheckCycle(args),true);assert.equal(opens,1);assert.equal(gets,1);
    assert.equal(bodies.at(-1).errorCode,'PC_GENERIC_RECHECK_EVIDENCE_MISSING');assert.equal(writes,0);
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
