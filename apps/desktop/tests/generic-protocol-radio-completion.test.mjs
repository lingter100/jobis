import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {inspectGenericCompletion} from '../src/generic-action-completion.mjs';

test('필수 선택 묶음은 선택된 한 항목으로 충족하며 다른 묶음의 선택으로 대체하지 않는다',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const page=await browser.newPage();let snapshot;
 try{
  await page.route('https://example.com/**',r=>r.fulfill({contentType:'text/html',body:
   '<button role="radio" aria-required="true" aria-checked="true" data-group="education.0.status">Graduated</button><button role="radio" aria-required="true" aria-checked="false" data-group="education.0.status">Studying</button><button role="radio" aria-required="true" aria-checked="false" data-group="education.1.status">Other school</button>'}));
  await page.goto('https://example.com/form');
  const protocol={describe:async(handle,raw)=>({binding:{name:await handle.getAttribute('data-group'),complex:{mode:'tab'}},meta:raw})};
  snapshot=await captureGenericActionPage(page,{allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{},protocol});
  const result=await inspectGenericCompletion({snapshot});
  assert.deepEqual(result.missingRequired.map(x=>x.label),['Other school']);
  assert.equal(result.blocked,true);
 }finally{await snapshot?.close();await browser.close();}
});
