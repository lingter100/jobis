import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { executeGenericAction } from '../src/generic-action-executor.mjs';
import { createGenericCoverage,genericCoverageSaveReady } from '../src/generic-action-coverage.mjs';
import { inspectGenericCompletion } from '../src/generic-action-completion.mjs';
import { createGenericActionPolicy,genericHash,genericPlanDigest } from '../src/generic-action-policy.mjs';

test('승인된 native 라디오 선택의 같은 그룹만 확인하며 변경·교체는 재실행 없이 보류한다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const context=await browser.newContext(),page=await context.newPage(),origin='https://example.com',coverage=createGenericCoverage();
  let snapshot,policy,clicks=0;
  const html=`<form id="one"><label>Approved choice<input type="radio" name="group" required></label><label>Peer choice<input type="radio" name="group" required></label>
    <label>Different name<input type="radio" name="other"></label><label>Checkbox peer<input type="checkbox" name="group"></label></form>
    <form><label>Different form<input type="radio" name="group"></label></form>
    <div id="shadow"></div><script>document.getElementById('shadow').attachShadow({mode:'open'}).innerHTML='<label>Different root<input type="radio" name="group"></label>';</script>
    <iframe srcdoc="&lt;label&gt;Different frame&lt;input type=radio name=group&gt;&lt;/label&gt;"></iframe>`;
  const captured={allowedOrigin:origin,ownerId:'7',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{}};
  try{
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto(origin+'/form');
    await page.evaluate(()=>{globalThis.radioClicks=0;document.addEventListener('click',()=>globalThis.radioClicks++);});
    policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,assertCurrent:async()=>{},assertPublicUrl:async()=>{},
      authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]})});
    snapshot=await captureGenericActionPage(page,captured);await coverage.observe(snapshot,1);
    const target=snapshot.observation.elements.find(row=>row.name==='Approved choice');
    const material={approved:true,ownerId:'7',jobId:'job',materialRef:'profile:choice',revision:'1',kind:'profile',text:'Approved choice',sha256:genericHash('Approved choice')};
    const receipt=await executeGenericAction({page,snapshot,action:{action:'check',element_ref:target.ref},resolveMaterial:async()=>material,
      checkAction:plan=>policy.checkAction(plan),journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
    await coverage.receipt(snapshot,receipt);clicks=await page.evaluate(()=>globalThis.radioClicks);assert.equal(clicks,1);
    let summary=coverage.summary();assert.equal(summary.observedFields,7);assert.equal(summary.confirmedFields,2);
    for(const label of ['Approved choice','Peer choice']){
      const item=summary.items.find(row=>row.label===label);assert.equal(item.status,'confirmed');assert.equal(item.operationId,receipt.operationId);
    }
    for(const label of ['Different name','Checkbox peer','Different form','Different root','Different frame'])
      assert.equal(summary.items.find(row=>row.label===label).status,'unprocessed');
    // 다른 네이티브 그룹과 체크박스를 정상 미선택으로 추측하지 않는다.
    assert.equal(genericCoverageSaveReady(summary),false);
    await snapshot.close();snapshot=await captureGenericActionPage(page,captured);await coverage.observe(snapshot,2);
    assert.equal(coverage.summary().confirmedFields,2);assert.equal(await page.evaluate(()=>globalThis.radioClicks),clicks);
    assert.deepEqual((await inspectGenericCompletion({snapshot})).missingRequired,[]);
    // 실제 checked 상태가 바뀌면 같은 영수증으로 동료 항목을 통과시키지 않는다.
    await page.getByLabel('Peer choice',{exact:true}).evaluate(element=>{element.checked=true;});
    await snapshot.close();snapshot=await captureGenericActionPage(page,captured);await coverage.observe(snapshot,3);
    summary=coverage.summary();assert.equal(summary.confirmedFields,0);assert.equal(summary.existingUnverifiedFields,2);
    assert.equal(await page.evaluate(()=>globalThis.radioClicks),clicks);
    // 전체 그룹이 교체돼도 이름만 같다는 이유로 과거 확인 상태를 상속하지 않는다.
    await page.locator('#one').evaluate(form=>{form.innerHTML=form.innerHTML;});
    await snapshot.close();snapshot=await captureGenericActionPage(page,captured);await coverage.observe(snapshot,4);
    assert.ok(coverage.summary().ambiguousFields>=4);assert.equal(genericCoverageSaveReady(coverage.summary()),false);
  }finally{await coverage.close();await snapshot?.close();await policy?.close();await browser.close();}
});
