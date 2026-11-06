import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {assertGenericAttachmentAreaEmpty} from '../src/generic-file-selection.mjs';

test('독립 첨부 두 영역을 기존첨부로 오인하지 않고 같은 영역의 파일은 보존한다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const page=await browser.newPage();
  try{
    await page.setContent('<fieldset><legend>Documents</legend><div><label>Photo<input id="photo" type="file"></label><span id="photo-state" role="status"></span></div><div><label>Certificate<input id="certificate" type="file"></label><a download href="/existing">saved.pdf</a></div></fieldset>');
    const photo=await page.locator('#photo').elementHandle(),certificate=await page.locator('#certificate').elementHandle();
    await assertGenericAttachmentAreaEmpty({handle:photo});
    await assert.rejects(assertGenericAttachmentAreaEmpty({handle:certificate}),/EXISTING_ATTACHMENT/);
    await page.locator('#photo-state').evaluate(element=>{element.textContent='첨부됨: saved.png';});
    await assert.rejects(assertGenericAttachmentAreaEmpty({handle:photo}),/EXISTING_ATTACHMENT/);
    await page.locator('#photo-state').evaluate(element=>{element.textContent='허용 파일: .png';});
    await assertGenericAttachmentAreaEmpty({handle:photo});
    assert.equal(await photo.evaluate(element=>element.files.length),0);
    await photo.dispose();await certificate.dispose();
    await page.setContent('<fieldset><input id="one" type="file"><input id="two" type="file"></fieldset>');
    const ambiguous=await page.locator('#one').elementHandle();
    await assert.rejects(assertGenericAttachmentAreaEmpty({handle:ambiguous}),/ATTACHMENT_AREA_AMBIGUOUS/);await ambiguous.dispose();
  }finally{await browser.close();}
});
