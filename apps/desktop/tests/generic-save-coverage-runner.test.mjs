import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { runGenericActionJob } from '../src/generic-action-runner.mjs';
import { genericDigest,genericPlanDigest } from '../src/generic-action-policy.mjs';

test('모델이 기존값·앞 단계 항목을 건너뛰면 최종 저장하지 않고 선택 자료없음만 계속한다',async()=>{
  let writes=0;
  const server=createServer((request,response)=>{
    if(request.method!=='GET'){writes++;response.end('{}');return;}
    const form=request.url==='/prior'?'<label>School<input></label><button type="button" onclick="document.querySelector(\'label\').hidden=true;this.hidden=true">Next</button>':
      request.url==='/optional'?'<label>Optional career<input></label>':'<label>Existing answer<textarea>Existing original</textarea></label>';
    response.setHeader('content-type','text/html;charset=utf-8');
    response.end(form+'<button type="button" onclick="fetch(\'/draft\',{method:\'POST\',body:\'{}\'})">Save draft</button>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{for(const mode of ['existing','prior','optional']){
    const expiresAt=new Date(Date.now()+90000).toISOString(),device={deviceId:randomUUID(),ownerId:'7',expiresAt};
    const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,state:'observing',executionMode:'generic-action.v1',applicationUrl:origin+'/'+mode,expiresAt};
    const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,
      inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64),allowedActions:['click','fill','done'],maxSteps:5};
    const entries=new Map(),results=[];let calls=0,authorizes=0,resolves=0;
    const transport={program:async()=>program,
      suggest:async(_device,_job,body)=>{calls++;
        const name=mode==='prior'&&calls===1?'Next':mode==='optional'&&calls===1?'Optional career':'Save draft';
        return {contractVersion:'web-action-suggestion.v1',jobId:job.id,siteSessionId:body.siteSessionId,
          pageRevision:body.pageRevision,sequence:body.sequence,observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,
          suggestion:mode==='optional'&&calls>1?{action:'done',element_ref:null}:
            {action:mode==='optional'?'fill':'click',element_ref:body.elements.find(row=>row.name===name).ref}};},
      resolve:async()=>{resolves++;throw Object.assign(new Error('WEB_ACTION_MATERIAL_MISSING'),{code:'WEB_ACTION_MATERIAL_MISSING'});},
      authorize:async(_device,_job,body)=>{authorizes++;assert.equal(mode,'prior');assert.equal(calls,1);
        return{leaseId:'read-navigation',requestSha256:genericPlanDigest(body.plan),expiresAt:new Date(Date.now()+15000).toISOString(),requests:[]};},
      receipt:async(_device,_job,{receipt})=>({accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false}),
      result:async(_device,_job,result)=>{results.push(result);return{accepted:true};},
    };
    const args={job,device,transport,allowLoopbackForTest:true,assertOwner:async()=>{},
      store:{read:async key=>structuredClone(entries.get(key)??null),write:async(key,value)=>entries.set(key,structuredClone(value))},
      jobs:{event:async()=>({...job,state:'observing'})},
      openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(job.applicationUrl);return{page,close:()=>context.close()};}};
    if(mode==='optional'){
      await runGenericActionJob(args);assert.equal(calls,2);assert.equal(resolves,1);assert.equal(authorizes,0);
      assert.equal(results[0].completion.blocked,false);assert.equal(results[0].completion.coverage.unavailableFields,1);
      assert.equal(entries.get('generic-job-'+job.id).optionalNoMaterial[0].writeDispatched,false);
    }else{
      await assert.rejects(runGenericActionJob(args),/PC_GENERIC_INCOMPLETE_FORM/);
      assert.equal(calls,mode==='prior'?4:1);assert.equal(authorizes,mode==='prior'?1:0);assert.equal(resolves,0);
      assert.equal(results[0].completion.blocked,true);assert.equal(results[0].completion.coverage.wholeFormComplete,false);
      if(mode==='prior')assert.equal(entries.get('generic-job-'+job.id).saveRecoveries.length,2);
      else assert.equal(entries.get('generic-job-'+job.id).saveRecoveries,undefined);
      if(mode==='existing')assert.equal(results[0].completion.coverage.existingUnverifiedFields,1);
      else assert.equal(results[0].completion.coverage.unprocessedFields,1);
    }
    assert.equal(writes,0);
  }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
