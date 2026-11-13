import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {describeInputElement} from '../src/input-element-metadata.mjs';
import {describeNextControl,isNextControl} from '../src/input-next-step.mjs';

const origin='https://wins21.recruiter.co.kr';
const field=(control,extra='')=>`<div><span aria-hidden="true" style="visibility:hidden">프로젝트 경험</span><div><p>프로젝트 경험</p><span>*</span></div><div>${control}${extra}</div></div>`;
test('MRS2의 단일 문단 제목과 길이 표시를 연결하고 다른 칸·출처·숨긴 제목은 거절한다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:field('<textarea name="answer"></textarea>','<p>0글자 입력 (최소 30자 - 최대 700자)</p>')}));
  await page.goto(origin+'/v1/applicant/resume-form/1?step=4');
  const read=()=>page.locator('textarea').first().evaluate(describeInputElement);
  const value=await read();assert.equal(value.label,'프로젝트 경험');assert.equal(value.maxLength,700);assert.equal(value.required,true);assert.equal(value.platformBinding.minLength,30);
  await page.locator('body').evaluate(e=>e.insertAdjacentHTML('beforeend','<button type="button">다음</button>'));
  assert.equal(isNextControl(await page.locator('button').evaluate(describeNextControl)),false);
  await page.locator('textarea').fill('테스트');assert.deepEqual(await read(),value);
  await page.locator('textarea').evaluate(e=>e.insertAdjacentHTML('afterend','<input name="other">'));
  assert.equal((await read()).label,'');
  await page.setContent(field('<textarea name="answer"></textarea>').replace('<p>','<p hidden>'));
  assert.equal((await read()).label,'');
  await page.goto('https://other.example.test/v1/applicant/resume-form/1?step=4');
  assert.equal((await read()).label,'');
 }finally{await browser.close()}
});
