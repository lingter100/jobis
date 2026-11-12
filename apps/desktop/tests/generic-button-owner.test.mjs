import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('form 없는 단계 버튼은 이동하고 실제 form 연결·최종 제출은 계속 차단한다',async()=>{
 const browser=await chromium.launch({headless:true});const page=await browser.newPage();let policy,snapshot;
 const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
 try{
  await page.route('https://example.com/**',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:`<form id="f"><button>실제 제출</button></form>
   <button form="f">외부 연결 제출</button><button id="stage" onclick="document.querySelector('output').textContent='Education'">학력</button>
   <button onclick="window.finalAttempt=true">최종 제출</button><output></output>`}));
  await page.goto('https://example.com/form');
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:scope.allowedOrigin,assertCurrent:async()=>{},assertPublicUrl:async()=>{},
   authorize:async plan=>({leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+10000).toISOString()})});
  const read=async()=>{await snapshot?.close();snapshot=await captureGenericActionPage(page,scope);};
  await read();const field=name=>snapshot.observation.elements.find(e=>e.name===name);
  assert.equal(field('학력').type,'button');assert.equal(field('실제 제출').type,'submit');assert.equal(field('외부 연결 제출').type,'submit');
  const run=name=>executeGenericAction({page,snapshot,action:{action:'click',element_ref:field(name).ref},checkAction:policy.checkAction,
   journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  await run('학력');assert.equal(await page.locator('output').textContent(),'Education');
  for(const name of ['실제 제출','외부 연결 제출','최종 제출']){await read();await assert.rejects(()=>run(name),/BLOCKED/);}
  assert.equal(await page.evaluate(()=>window.finalAttempt),undefined);
  await page.locator('#stage').evaluate(e=>e.setAttribute('form','f'));await read();assert.equal(field('학력').type,'submit');
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
