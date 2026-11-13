import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {inputAuthenticationRequired} from '../src/input-authentication.mjs';
import {waitForInputSurface} from '../src/input-surface-ready.mjs';

test('지원서 주소의 MRS 만료 화면은 빈 양식이 아니라 로그인 필요 상태다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<p>세션이 만료되었어요.</p><button>다시 로그인</button>'}));
  await page.goto('https://wins21.recruiter.co.kr/v1/applicant/resume-form/7?step=1');
  assert.equal(await inputAuthenticationRequired(page,'https://wins21.recruiter.co.kr'),true);
  await waitForInputSurface(page,new AbortController().signal,100);
  await page.getByRole('button').evaluate(b=>b.remove());
  assert.equal(await inputAuthenticationRequired(page,'https://wins21.recruiter.co.kr'),false);
  await assert.rejects(waitForInputSurface(page,new AbortController().signal,100),/FORM_NOT_READY/);
  await page.goto('https://other.example.test/apply');
  assert.equal(await inputAuthenticationRequired(page,'https://other.example.test'),false);
 }finally{await browser.close();}
});

test('MRS 만료 시각이 지났으면 만료 화면이 뜨기 전에도 로그인 필요 상태다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<form><input name="school"></form>'}));
  await page.goto('https://wins21.recruiter.co.kr/v1/applicant/resume-form/7?step=2');
  assert.equal(await inputAuthenticationRequired(page,'https://wins21.recruiter.co.kr'),false);
  await page.evaluate(()=>localStorage.setItem('session-expires',new Date(Date.now()-60000).toISOString()));
  assert.equal(await inputAuthenticationRequired(page,'https://wins21.recruiter.co.kr'),true);
  await page.evaluate(()=>localStorage.setItem('session-expires',new Date(Date.now()+3600000).toISOString()));
  assert.equal(await inputAuthenticationRequired(page,'https://wins21.recruiter.co.kr'),false);
  await page.evaluate(()=>localStorage.setItem('session-expires','not-a-date'));
  assert.equal(await inputAuthenticationRequired(page,'https://wins21.recruiter.co.kr'),false);
 }finally{await browser.close();}
});
