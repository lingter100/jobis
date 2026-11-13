import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('가려진 버튼형 선택칸은 실행권 전에 중앙 이동하고 승인 선택값만 입력한다',async()=>{
  const server=createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(`
    <div style="height:950px"></div><button type="button" role="combobox" aria-label="Location" aria-controls="options" aria-valuetext="" aria-expanded="false"
      onclick="document.getElementById('options').hidden=false;this.setAttribute('aria-expanded','true')">Choose</button>
    <div id="options" role="listbox" hidden><button type="button" role="option" onclick="const c=document.querySelector('[role=combobox]');c.setAttribute('aria-valuetext',this.textContent);c.setAttribute('aria-expanded','false');this.parentElement.hidden=true">City A</button></div>
    <div style="height:1200px"></div><footer style="position:fixed;bottom:0;left:0;right:0;height:100px;background:white">Save draft</footer>`);});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:800,height:600}});
  const origin='http://127.0.0.1:'+server.address().port;
  const context={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  let snapshot,policy,authorized=0;
  try{
    await page.goto(origin);await page.getByRole('combobox').evaluate(e=>e.scrollIntoView({block:'end'}));
    policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{},
      authorize:async plan=>{authorized++;assert.equal(await page.getByRole('combobox').evaluate(e=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+10,r.y+10)===e;}),true);
        return{requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]};}});
    snapshot=await captureGenericActionPage(page,context);
    const material={approved:true,ownerId:'owner',jobId:'job',materialRef:'profile:location',revision:'1',kind:'profile',text:'City A',sha256:genericHash('City A')};
    const receipt=await executeGenericAction({page,snapshot,action:{action:'select',element_ref:snapshot.observation.elements.find(e=>e.role==='combobox').ref},
      checkAction:policy.checkAction,resolveMaterial:async()=>material,journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
    assert.equal(receipt.verified,true);assert.equal(authorized,1);assert.equal(await page.getByRole('combobox').getAttribute('aria-valuetext'),'City A');
  }finally{await snapshot?.close();await policy?.close();await browser.close();await new Promise(r=>server.close(r));}
});
