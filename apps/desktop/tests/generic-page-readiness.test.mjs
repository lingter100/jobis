import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {readySnapshot} from '../src/generic-action-runner.mjs';

test('본문 건너뛰기뿐인 초기 화면은 기다리고 실제 제어 요소가 안정된 뒤 관찰한다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const context=await browser.newContext(),page=await context.newPage(),origin='https://forms.example.test';
  try{
    await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<a href="#main">본문 바로가기</a><main id="main"></main>'}));
    await page.goto(origin+'/posting');
    const ctx={allowedOrigin:origin,ownerId:'1',jobId:'synthetic',siteSessionId:'synthetic',assertCurrent:async()=>{}};
    const signal=new AbortController().signal;
    await page.evaluate(()=>setTimeout(()=>{document.querySelector('main').innerHTML='<a href="/form" target="_blank">지원서 작성</a>';},700));
    const started=Date.now(),snapshot=await readySnapshot(page,ctx,signal);
    assert.ok(Date.now()-started>=700);assert.deepEqual(snapshot.observation.elements.map(x=>x.name),['본문 바로가기','지원서 작성']);await snapshot.close();
    await page.goto(origin+'/empty');
    await assert.rejects(readySnapshot(page,ctx,signal,{timeoutMs:350,stableMs:100}),/PC_INPUT_FORM_NOT_READY/);
    const cancelled=new AbortController();cancelled.abort();await assert.rejects(readySnapshot(page,ctx,cancelled.signal),{name:'AbortError'});
  }finally{await context.close();await browser.close();}
});
