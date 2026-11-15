import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {createGenericPausedSessions} from '../src/generic-paused-session.mjs';
import {genericHash,genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {inspectGenericSelectedFiles} from '../src/generic-file-selection.mjs';

test('같은 상태의 반복 클릭은 화면·원 ACK·첨부를 보존하며 멈추고 실제 DOM·선택 변화는 허용한다',{timeout:25000},async()=>{
 let writes=0;const server=createServer((request,response)=>{
  if(request.method!=='GET')writes++;
  response.setHeader('content-type','text/html;charset=utf-8');
  response.end(`<label>Name<input id="name" oninput="window.inputs=(window.inputs??0)+1"></label>
   <label>자격증 증빙<input type="file" accept="application/pdf"></label>
   <label>Choice<select id="choice"><option>First</option><option>Second</option></select></label>
   <button type="button" id="preview" onclick="window.clicks=(window.clicks??0)+1;
    if(location.pathname==='/selection')choice.selectedIndex=1-choice.selectedIndex;
    if(location.pathname==='/dom'){const e=document.createElement('input');e.setAttribute('aria-label','Detail '+window.clicks);document.getElementById('details').append(e);}">Attachment preview</button>
   <div id="details"></div><button type="button" onclick="window.saves=(window.saves??0)+1">Save draft</button>`);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true}),bytes=Buffer.from('%PDF-1.4\nsynthetic certificate');
 try{for(const mode of ['loop','dom','selection']){
  const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
  const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'observing',executionMode:'generic-action.v1',applicationUrl:origin+'/'+mode,expiresAt};
  const material={approved:true,ownerId:'7',jobId:job.id,materialRef:'name',revision:'1',kind:'profile',text:'Synthetic issuer',sha256:genericHash('Synthetic issuer')};
  const file={approved:true,ownerId:'7',jobId:job.id,materialRef:'file',revision:'1',kind:'file',purpose:'CERTIFICATE',sha256:genericHash(bytes),
   file:{name:'synthetic.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)}};
  const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
   materialScopeHash:'a'.repeat(64),allowedActions:['fill','upload','click','done'],maxSteps:12};
  const entries=new Map(),store={read:async key=>structuredClone(entries.get(key)??null),write:async(key,value)=>entries.set(key,structuredClone(value))};
  const pauses=createGenericPausedSessions({store}),acks=[],results=[],notifications=[];let live,authorizations=0,suggestions=0;
  const transport={program:async()=>program,suggest:async(_d,_j,body)=>{
   // 두 번 눌러도 달라지지 않은 단추는 세 번째 제안에서 거절되고 다음 관찰부터 보이지 않는다. 그때는 끝낸다(2026-11-15).
   suggestions++;const wanted=body.sequence===1?'fill':body.sequence===2?'upload':mode!=='loop'&&body.sequence===7?'done':'click';
   const action=wanted==='click'&&!body.elements.some(e=>e.name==='Attachment preview')?'done':wanted;
   return{contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:body.sequence,siteSessionId:body.siteSessionId,
    pageRevision:body.pageRevision,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
    suggestion:{action,element_ref:action==='done'?null:body.elements.find(e=>e.name===(action==='fill'?'Name':action==='upload'?'자격증 증빙':'Attachment preview')).ref}};},
   resolve:async(_d,_j,body)=>body.action.action==='upload'?file:material,file:async()=>Buffer.from(bytes),
   authorize:async(_d,_j,body)=>{authorizations++;return{leaseId:randomUUID(),requestSha256:body.requestSha256,expiresAt,requests:[]};},
   receipt:async(_d,_j,{receipt})=>{acks.push(structuredClone(receipt));return{accepted:true,operationId:receipt.operationId,
    receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false};},
   result:async(_d,_j,result)=>{results.push(result);return{accepted:true};}};
  try{
   const run=runGenericActionJob({job,device,transport,store,assertOwner:async()=>{},allowLoopbackForTest:true,
    jobs:{event:async()=>({...job,state:'observing'})},notify:(state,message)=>notifications.push({state,message}),
    preserveSession:row=>pauses.retain(row),openPage:async()=>{const context=await browser.newContext();live=await context.newPage();
     await live.goto(job.applicationUrl);return{page:live,close:()=>context.close()};}});
   assert.equal((await run).status,'model_stopped_unverified');
   assert.equal(live.isClosed(),false);assert.equal(pauses.occupied,true);
   const state=await live.evaluate(()=>({clicks:window.clicks,inputs:window.inputs,saves:window.saves??0}));
   assert.deepEqual(state,{clicks:mode==='loop'?2:4,inputs:1,saves:0});
   assert.equal(authorizations,mode==='loop'?4:6);assert.equal(suggestions,mode==='loop'?6:7);
   assert.equal(acks.length,authorizations);assert.equal(acks.filter(row=>row.action==='upload').length,1);
   assert.equal(await live.locator('#name').inputValue(),material.text);
   const handle=await live.locator('input[type=file]').elementHandle();
   assert.equal((await inspectGenericSelectedFiles(handle))[0].sha256,file.sha256);await handle.dispose();
   const journal=entries.get('generic-job-'+job.id);
   assert.deepEqual(journal.receipts,acks);assert.ok(notifications.some(row=>row.state==='paused_unsaved'));
   if(mode==='loop'){
    // 세 번째는 누르지 않고 거절만 남긴다. 작업은 끝내지 않는다.
    assert.equal(journal.clickProgress.dispatches.length,2);assert.equal(journal.noProgressClickRejections.length,1);
    assert.equal(journal.noProgressClickRejections[0].writeDispatched,false);
   }
   assert.equal(await live.evaluate(()=>fetch('/blocked-after-pause',{method:'POST',body:'synthetic'}).then(()=>false,()=>true)),true);
   assert.equal(writes,0);
  }finally{await pauses.close('test_finished');}
 }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
