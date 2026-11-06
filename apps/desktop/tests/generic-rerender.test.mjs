import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { executeGenericAction } from '../src/generic-action-executor.mjs';
import { createGenericActionPolicy,genericHash,genericPlanDigest } from '../src/generic-action-policy.mjs';
import { verifyGenericRequest } from '../src/generic-request-validator.mjs';

test('입력 후 전체 그룹이 재렌더되어도 클릭을 반복하지 않고 유일한 항목을 읽어 검증한다',async()=>{
  let requests=0;
  const fields=checked=>`<legend>Application</legend><label>Name<input name="name" value="Existing original"></label><label>Remote work<input name="remote" type="checkbox" ${checked?'checked':''}></label>`;
  const server=createServer((request,response)=>{
    if(request.method==='POST'){requests++;request.resume();request.on('end',()=>response.end('{}'));return;}
    const replacement=fields(true)+(request.url==='/ambiguous'?'<label>Remote work<input name="remote" type="checkbox" checked></label>':'');
    response.setHeader('Content-Type','text/html; charset=utf-8');response.end(`<fieldset>${fields(false)}</fieldset><script>
      window.changes=0;document.querySelector('[name=remote]').onchange=function(){window.changes++;this.closest('fieldset').innerHTML=${JSON.stringify(replacement)};
      fetch('/field-update',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Existing original',remote:true})});};</script>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const context=await browser.newContext(),page=await context.newPage();
  const scope={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{},verifyRequest:verifyGenericRequest,
    authorize:async plan=>({leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+30000).toISOString()}),
    authorizeRequest:async({leaseId,request,proof})=>({leaseId,...request,maxBytes:request.sizeBytes,count:1,proofSha256:proof.proofSha256,expiresAt:new Date(Date.now()+25000).toISOString()})});
  const material={approved:true,ownerId:'owner',jobId:'job',materialRef:'remote',revision:'1',kind:'profile',text:'true',boolean:true,sha256:genericHash('true')};
  let receipt;const journal={async begin(){return {status:'reserved',fresh:true};},async complete(value){receipt=value;}};
  try{
    await page.goto(origin);const snapshot=await captureGenericActionPage(page,scope);
    try{const row=snapshot.observation.elements.find(item=>item.name==='Remote work');
      const result=await executeGenericAction({page,snapshot,action:{action:'check',element_ref:row.ref},checkAction:plan=>policy.checkAction(plan),resolveMaterial:async()=>material,journal});
      assert.equal(result.verified,true);assert.equal(result.reconnectedAfterRender,true);assert.equal(result.network.writeRequests,1);
      assert.equal(await page.evaluate(()=>window.changes),1);assert.equal(await page.locator('[name=remote]').isChecked(),true);
      assert.equal(await page.locator('[name=name]').inputValue(),'Existing original');assert.equal(requests,1);assert.equal(receipt.status,'input_verified');
    }finally{await snapshot.close();}
    await page.goto(origin+'/ambiguous');const ambiguous=await captureGenericActionPage(page,scope);
    try{const row=ambiguous.observation.elements.find(item=>item.name==='Remote work');
      await assert.rejects(executeGenericAction({page,snapshot:ambiguous,action:{action:'check',element_ref:row.ref},
        checkAction:plan=>policy.checkAction(plan),resolveMaterial:async()=>material,journal}),/REBOUND_TARGET_AMBIGUOUS/);
      assert.equal(await page.evaluate(()=>window.changes),1);assert.equal(receipt.status,'needs_review');
    }finally{await ambiguous.close();}
  }finally{await policy.close();await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});
