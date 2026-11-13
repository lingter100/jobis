import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage,genericCoverageSaveReady} from '../src/generic-action-coverage.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {genericReadbackExpectation,verifyGenericReadback} from '../src/generic-action-readback.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('직접 연결된 조건부 항목만 비활성으로 구분하고 새 연결에서 조건과 대상 상태를 함께 확인한다',{timeout:25000},async()=>{
 let variant='direct',serverChecked=false,forceVisible=false,writes=0;
 const server=createServer((request,response)=>{if(request.method!=='GET')writes++;
  response.setHeader('content-type','text/html;charset=utf-8');response.end(`<form><label>Current<input id="current" type="checkbox" ${variant==='unrelated'?'':'aria-controls="end-area"'}></label>
   <div id="end-area"><label>End<input id="end" required value="${variant==='clear_value'?'existing original':''}"></label></div></form><button type="button">Next</button>
   <script>function change(){const area=document.getElementById('end-area'),end=document.getElementById('end'),on=document.getElementById('current').checked;
    if(!on)return;end.required=false;if(${JSON.stringify(variant)}==='deleted'){area.remove();return;}
    if(${JSON.stringify(variant)}==='clear_value')end.value='';
    if(${JSON.stringify(variant)}==='navigation'){document.querySelector('form').hidden=true;return;}
    area.hidden=${variant==='optional'||forceVisible?'false':'true'};}
    current.onchange=change;current.checked=${serverChecked};change();</script>`);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{for(variant of ['direct','unrelated','optional','deleted','navigation','clear_value']){
  serverChecked=false;forceVisible=false;const context=await browser.newContext(),page=await context.newPage(),coverage=createGenericCoverage();let snapshot,policy;
  const scope={allowedOrigin:origin,ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  const material={approved:true,ownerId:'cpu',jobId:'cpu',revision:'v1',materialRef:'profile:current',kind:'profile',boolean:true,sha256:genericHash('true')};
  try{
   await page.goto(origin+'/form');policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{},
    authorize:async plan=>({leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+10000).toISOString()})});
   snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,1);
   const trigger=[...snapshot.targets.values()].find(row=>row.meta.name==='Current');
   const receipt=await executeGenericAction({page,snapshot,action:{action:'check',element_ref:trigger.element.ref},resolveMaterial:async()=>material,
    checkAction:plan=>policy.checkAction(plan),journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
   await coverage.receipt(snapshot,receipt);
   if(variant==='direct'){
    assert.equal(receipt.conditionalEffects.length,1);assert.equal(coverage.summary().inactiveFields,1);assert.equal(genericCoverageSaveReady(coverage.summary()),true);
    const inactive=coverage.summary().items.find(row=>row.status==='inactive');assert.equal(inactive.conditionStateSha256,receipt.afterStateSha256);
    assert.equal(inactive.conditionTargetStateSha256,receipt.conditionalEffects[0].stateSha256);
    const expected=await genericReadbackExpectation(snapshot,receipt,material);serverChecked=true;
    const read=()=>verifyGenericReadback({sourcePage:page,expectations:[expected],context:scope,
     openReadback:async()=>{const fresh=await browser.newContext(),freshPage=await fresh.newPage();return{page:freshPage,
      audit:()=>({readOnly:true,allowedWriteRequests:0,blockedWriteRequests:0}),close:()=>fresh.close()};}});
    assert.equal((await read()).status,'verified');forceVisible=true;
    const mismatch=await read();assert.equal(mismatch.status,'needs_review');assert.equal(mismatch.fields[0].status,'mismatch');
    await page.locator('#current').evaluate(element=>{element.checked=false;document.getElementById('end-area').hidden=false;document.getElementById('end').required=true;});
    await snapshot.close();snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,2);
    assert.equal(coverage.summary().inactiveFields,0);assert.equal(genericCoverageSaveReady(coverage.summary()),false);
   }else{assert.equal(receipt.conditionalEffects?.length??0,0);assert.equal(coverage.summary().inactiveFields,0);assert.equal(genericCoverageSaveReady(coverage.summary()),false);}
   assert.equal(writes,0);
  }finally{await snapshot?.close();await coverage.close();await policy?.close();await context.close();}
 }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
