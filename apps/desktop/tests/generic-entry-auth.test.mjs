import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {genericDigest,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('모델의 진입 클릭 뒤 로그인은 이어가지만 완료 입력 뒤 인증 만료는 다시 열지 않는다',async t=>{
  for(const hasInput of [false,true])await t.test(hasInput?'입력 후 인증 만료 보존':'입력 전 인증 연결',async()=>{
    let reads=0,writes=0;
    const server=createServer((req,res)=>{
      if(req.method!=='GET')writes++;
      if(req.url==='/signin')reads++;
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end(req.url==='/signin'?'<label>비밀번호<input type="password"></label>':req.url==='/form'?'<label>학교<input></label>':
        `${hasInput?'<label>이름<input></label>':''}<a href="/signin" ${hasInput?'':'target="_blank"'}>지원서 수정</a>`);
    });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port,expiresAt=new Date(Date.now()+90000).toISOString();
    const device={ownerId:'7',deviceId:randomUUID(),expiresAt};
    const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,applicationUrl:origin+'/',expiresAt,state:'observing',executionMode:'generic-action.v1'};
    const program={id:randomUUID(),jobId:job.id,ownerId:'7',deviceId:device.deviceId,origin,expiresAt,maxSteps:8,
      allowedActions:['click','fill','needs_user_input'],approvedMaterials:[],inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'a'.repeat(64)};
    const entries=new Map(),events=[],receipts=[];let opens=0,auth=0,suggests=0;
    const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
    const open=async url=>{const context=await browser.newContext(),page=await context.newPage();await page.goto(url);return {page,close:()=>context.close()};};
    const args={job,device,assertOwner:async()=>{},allowLoopbackForTest:true,
      store:{read:async key=>structuredClone(entries.get(key)),write:async(key,value)=>entries.set(key,structuredClone(value))},
      jobs:{event:async(_device,_job,event)=>{events.push(event);return {...job,state:event==='auth-required'?'waiting_auth':'observing'};}},
      openPage:async(input,signal,authChanged,existing)=>{
        opens++;assert.equal(input.applicationUrl,job.applicationUrl);
        if(!existing)return open(job.applicationUrl);
        auth++;assert.equal(existing.page.url(),origin+'/signin');assert.equal(receipts.length,1);
        await existing.close();await authChanged(true);const next=await open(origin+'/form');await authChanged(false);return next;
      },
      transport:{
        program:async()=>program,
        suggest:async(_device,_job,body)=>{
          suggests++;assert.equal(body.elements.some(e=>e.type==='password'),false);
          const field=body.elements.find(e=>e.name==='이름'),link=body.elements.find(e=>e.name==='지원서 수정');
          const suggestion=hasInput&&suggests===1?{action:'fill',element_ref:field.ref}:link?{action:'click',element_ref:link.ref}:{action:'needs_user_input',element_ref:null};
          return {contractVersion:'web-action-suggestion.v1',jobId:job.id,siteSessionId:body.siteSessionId,pageRevision:body.pageRevision,
            sequence:body.sequence,observationHash:genericDigest(body.elements),modelRef:'synthetic-policy',suggestion,inputAuthorized:false,submissionAuthorized:false};
        },
        resolve:async()=>({approved:true,ownerId:'7',jobId:job.id,materialRef:'profile:name',revision:'1',kind:'profile',text:'합성',sha256:genericHash('합성')}),
        authorize:async(_device,_job,body)=>({leaseId:randomUUID(),requestSha256:genericPlanDigest(body.plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
        receipt:async(_device,_job,body)=>{receipts.push(body.receipt);return {accepted:true,operationId:body.receipt.operationId,receiptSha256:genericPlanDigest(body.receipt),persisted:false,submissionAuthorized:false};},
        result:async()=>({accepted:true}),
      },
    };
    try{
      if(hasInput){await assert.rejects(runGenericActionJob(args),/PC_LOGIN_EXPIRED/);assert.equal(auth,0);assert.equal(opens,1);
        assert.equal(receipts.filter(r=>r.action==='fill').length,1);
      }else{const result=await runGenericActionJob(args);assert.equal(result.status,'needs_user_input');assert.equal(auth,1);assert.equal(opens,2);
        assert.ok(events.includes('auth-required')&&events.includes('auth-resumed'));assert.equal(receipts.length,1);
      }
      assert.equal(reads,1,'도달한 인증 화면을 다시 조회하지 않는다');assert.equal(writes,0);
    }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
  });
});
