import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { exactQuestionText,displayedCounterLimit } from '../src/generic-question-runner.mjs';

const browserPath=process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url));
test('칸 옆의 글자 수 표시는 문항 이름이 아니라 분량 제한으로 읽는다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:browserPath});
  try{
    const page=await browser.newPage();
    // 이름표가 칸과 연결되지 않고, 칸을 감싼 가장 작은 구역에는 글자 수 표시만 있는 양식.
    await page.setContent(`<div role="group"><label>지원하신 이유를 서술해주세요.<span> *</span></label>
      <div><div><textarea id="essay"></textarea></div><div><span>0</span>/<span>500</span></div></div></div>
      <div role="group"><label>활동내역</label><div><textarea id="plain"></textarea></div></div>`);
    assert.equal((await page.locator('#essay').evaluate(exactQuestionText)).replace(/\s+/g,' '),'지원하신 이유를 서술해주세요. *');
    assert.deepEqual(await page.locator('#essay').evaluate(displayedCounterLimit),{unit:'UTF16',max:500,basis:'displayed'});
    assert.equal(await page.locator('#plain').evaluate(exactQuestionText),'활동내역');
    assert.equal(await page.locator('#plain').evaluate(displayedCounterLimit),null);
  }finally{await browser.close();}
});
