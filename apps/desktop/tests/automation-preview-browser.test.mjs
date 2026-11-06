import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createAutomationPreview} from '../src/automation-preview.mjs';

test('실제 브라우저의 작업 화면만 읽고 비밀번호·인증 및 외부 프레임은 캡처하지 않는다',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{
  const page=await browser.newPage();let body='<label>지원 동기<textarea>합성 입력</textarea></label>', writes=0;
  await page.route('**/*',route=>{if(route.request().method()!=='GET')writes++;return route.fulfill({contentType:'text/html; charset=utf-8',body:new URL(route.request().url()).hostname==='auth.example.test'?'<p>인증 화면</p>':body});});
  await page.goto('https://careers.example.test/form');
  const preview=createAutomationPreview({getOwner:async()=>'1'});
  preview.register({ownerId:'1',jobId:'11111111-1111-4111-8111-111111111111',kind:'generic_input',page});
  const capture=async()=>{const s=await preview.status();return preview.capture({jobId:s.jobId,previewId:s.previewId,revision:s.revision});};
  const result=await capture();assert.match(result.imageDataUrl,/^data:image\/jpeg;base64,/);assert.ok(result.imageDataUrl.length>100);
  assert.equal(await page.locator('textarea').inputValue(),'합성 입력');assert.equal(writes,0);
  body='<iframe srcdoc="<label>합성 문항<textarea></textarea></label>"></iframe>';await page.reload();
  assert.match((await capture()).imageDataUrl,/^data:image\/jpeg;base64,/);
  body='<iframe srcdoc="<input type=password>"></iframe>';await page.reload();await assert.rejects(capture,/PC_PREVIEW_AUTHENTICATION/);
  body='<iframe sandbox srcdoc="<p>불명확한 외부 컨텍스트</p>"></iframe>';await page.reload();await assert.rejects(capture,/PC_PREVIEW_AUTHENTICATION/);
  body='<label>로그인 비밀번호<input type="password"></label>';await page.reload();
  await assert.rejects(capture,/PC_PREVIEW_AUTHENTICATION/);
  body='<input autocomplete="one-time-code">';await page.reload();await assert.rejects(capture,/PC_PREVIEW_AUTHENTICATION/);
  body='<h1>로그인</h1>';await page.reload();await assert.rejects(capture,/PC_PREVIEW_AUTHENTICATION/);
  body='<iframe src="https://auth.example.test/frame" title="로그인"></iframe>';await page.reload();
  await assert.rejects(capture,/PC_PREVIEW_AUTHENTICATION/);
  assert.equal(writes,0);preview.clear();
 }finally{await browser.close();}
});
