import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { createGenericCoverage } from '../src/generic-action-coverage.mjs';

// 실제 채용 사이트에서 본 동작(2026-11-14 토스 재직 기간): 한 칸에 값을 확정하면 옆 칸을 새 요소로 다시 그린다.
test('사이트가 새로 그린 칸은 같은 칸으로 이어 보되, 같은 이름의 칸이 늘어난 경우와 우리가 값을 넣은 칸은 잇지 않는다',async()=>{
  const server=createServer((_request,response)=>{response.setHeader('content-type','text/html;charset=utf-8');
    response.end('<div id="box"><label>Start<input id="start"></label><label>End<input id="end"></label><label>Company<input id="company"></label></div>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const page=await browser.newPage(),context={allowedOrigin:origin,ownerId:'7',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  const coverage=createGenericCoverage();let snapshot,sequence=0;
  const observe=async()=>{await snapshot?.close();snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,++sequence);return coverage.summary().items;};
  const rows=(items,label)=>items.filter(row=>row.label===label);
  const redraw=id=>page.evaluate(id=>{const old=document.getElementById(id),label=old.parentElement,next=old.cloneNode(false);old.remove();label.append(next);},id);
  try{
    await page.goto(origin+'/form');let items=await observe();
    const endKey=rows(items,'End')[0].fieldKey;
    // 1) 넣은 적 없는 칸을 사이트가 다시 그림 → 같은 칸으로 이어 본다.
    await redraw('end');items=await observe();
    assert.equal(rows(items,'End').length,1);assert.equal(rows(items,'End')[0].fieldKey,endKey);assert.equal(rows(items,'End')[0].status,'unprocessed');
    // 2) 우리가 값을 넣어 확인한 칸이 값을 그대로 가진 채 다시 그려짐 → 같은 칸으로 잇고 확인 상태를 유지한다.
    const start=[...snapshot.targets.values()].find(row=>row.meta.name==='Start');await start.handle.fill('2023-03-02');
    await coverage.receipt(snapshot,{verified:true,elementRef:start.element.ref,operationId:'b'.repeat(64),materialRef:'profile:start'});
    const startKey=rows(coverage.summary().items,'Start')[0].fieldKey;
    await page.evaluate(()=>{const old=document.getElementById('start'),label=old.parentElement,next=old.cloneNode(false);next.value=old.value;old.remove();label.append(next);});
    items=await observe();
    assert.equal(rows(items,'Start').length,1);assert.equal(rows(items,'Start')[0].fieldKey,startKey);assert.equal(rows(items,'Start')[0].status,'confirmed');
    // 3) 우리가 값을 넣어 확인한 칸이 다른 값으로 다시 그려짐 → 잇지 않는다(확인 상태를 새 요소에 물려주지 않는다).
    const company=[...snapshot.targets.values()].find(row=>row.meta.name==='Company');await company.handle.fill('approved');
    await coverage.receipt(snapshot,{verified:true,elementRef:company.element.ref,operationId:'a'.repeat(64),materialRef:'profile:company'});
    await page.evaluate(()=>{const old=document.getElementById('company'),label=old.parentElement,next=old.cloneNode(false);next.value='changed by site';old.remove();label.append(next);});
    items=await observe();
    assert.equal(rows(items,'Company').length,2);assert.ok(rows(items,'Company').every(row=>row.status==='ambiguous'));
    // 4) 같은 이름의 칸이 하나 더 생김(이전 칸도 그대로 보임) → 어느 칸인지 가릴 수 없으므로 기존처럼 둘 다 확인 불가.
    await page.evaluate(()=>{const label=document.createElement('label');label.append('Start',document.createElement('input'));document.getElementById('box').append(label);});
    items=await observe();
    assert.equal(rows(items,'Start').length,2);assert.ok(rows(items,'Start').every(row=>row.status==='ambiguous'));
  }finally{await snapshot?.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});
