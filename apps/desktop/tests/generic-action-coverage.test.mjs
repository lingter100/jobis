import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { createGenericCoverage } from '../src/generic-action-coverage.mjs';

test('선택 항목·이전 단계·동명 반복을 보존하고 모델 미호출을 자료없음으로 보지 않는다',async()=>{
  const server=createServer((_request,response)=>{response.setHeader('content-type','text/html;charset=utf-8');response.end('<label>Career<input></label><label>Saved<input value="private existing"></label><label>School<input></label><label>School<input></label><label>Document<input type="file"></label><button>Next</button>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const page=await browser.newPage(),context={allowedOrigin:origin,ownerId:'7',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  const coverage=createGenericCoverage();let snapshot;
  try{
    await page.goto(origin+'/first');snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,1);
    let result=coverage.summary();assert.equal(result.observedFields,5);assert.equal(result.unprocessedFields,2);
    assert.equal(result.existingUnverifiedFields,1);assert.equal(result.ambiguousFields,2);assert.equal(result.unavailableFields,0);
    const career=[...snapshot.targets.values()].find(row=>row.meta.name==='Career');await career.handle.fill('approved original');
    await coverage.receipt(snapshot,{verified:true,elementRef:career.element.ref,operationId:'a'.repeat(64),materialRef:'profile:career'});
    const careerKey=coverage.summary().items.find(row=>row.label==='Career').fieldKey;
    const file=[...snapshot.targets.values()].find(row=>row.meta.name==='Document');
    coverage.resolution(snapshot,file.element.ref,{code:'WEB_ACTION_MATERIAL_CONSTRAINT_MISMATCH'});
    assert.equal(coverage.summary().unavailableFields,0);
    coverage.resolution(snapshot,file.element.ref,{code:'WEB_ACTION_MATERIAL_MISSING'});
    assert.equal(coverage.summary().unavailableFields,1);
    await snapshot.close();snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,2);
    result=coverage.summary();assert.equal(result.observedFields,5);assert.equal(result.confirmedFields,1);
    assert.equal(result.items.find(row=>row.label==='Career').fieldKey,careerKey);
    await snapshot.close();await page.goto(origin+'/second');snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,3);
    result=coverage.summary();assert.equal(result.pagesObserved,2);assert.equal(result.observedFields,10);
    assert.equal(result.confirmedFields,1);assert.equal(result.wholeFormComplete,false);
    assert.equal(JSON.stringify(coverage.state).includes('private existing'),false);assert.equal(JSON.stringify(coverage.state).includes('approved original'),false);
    assert.equal(new Set(result.items.map(row=>row.fieldKey)).size,10);
    // 같은 DOM 위치라도 다른 항목으로 재사용되면 과거 확인을 상속하지 않는다.
    await snapshot.close();await page.locator('label').first().evaluate(label=>{label.firstChild.textContent='New role';});
    snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,4);
    assert.equal(coverage.summary().observedFields,11);assert.equal(coverage.summary().items.find(row=>row.label==='New role').status,'unprocessed');
  }finally{await coverage.close();await snapshot?.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});
