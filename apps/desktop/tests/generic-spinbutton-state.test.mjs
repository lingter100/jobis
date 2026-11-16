import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';

// 실제 채용 사이트에서 본 구조: 날짜를 년·월 조각 칸으로 나눠 받고, 빈 조각은 '년'·'월' 글자를 자리 표시로 보여 준다(2026-11-13 토스 지원서의 재직 기간).
test('빈 날짜 조각 칸의 자리 표시 글자를 입력된 값으로 읽지 않는다',{timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const context=await browser.newContext(),page=await context.newPage();let snapshot;
 const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
 try{
  await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:`
   <div role="group" aria-label="입사일">
    <div id="emptyYear" role="spinbutton" contenteditable="true" aria-label="년" aria-valuemin="1" aria-valuemax="9999">년</div>
    <div id="emptyMonth" role="spinbutton" contenteditable="true" aria-label="월" aria-valuemin="1" aria-valuemax="12">월</div>
   </div>
   <div role="group" aria-label="퇴사일">
    <div id="filledYear" role="spinbutton" contenteditable="true" aria-label="년" aria-valuenow="2023" aria-valuetext="2023" aria-valuemin="1" aria-valuemax="9999">2023</div>
   </div>
   <div id="note" contenteditable="true" role="textbox" aria-label="메모">적어 둔 글</div>`}));
  await page.goto('https://example.com/form');
  snapshot=await captureGenericActionPage(page,scope);
  const stateOf=async id=>{
   for(const target of snapshot.targets.values())if(await target.handle.evaluate((element,expected)=>element.id===expected,id))return target.meta.state;
   return undefined;
  };
  assert.equal(await stateOf('emptyYear'),'');
  // 년·월 조각은 하나의 날짜 칸으로 묶인다. 첫 조각이 대표이고 나머지 조각은 따로 행동 후보가 되지 않는다(2026-11-14).
  assert.equal(await stateOf('emptyMonth'),undefined);
  const named=[...snapshot.targets.values()].map(target=>target.meta).find(meta=>meta.dateSegments);
  assert.equal(named.name,'입사일');assert.equal(named.type,'month');
  // 값이 들어간 조각과 일반 편집 영역은 그대로 읽는다.
  assert.equal(await stateOf('filledYear'),'2023');
  assert.equal(await stateOf('note'),'적어 둔 글');
 }finally{await snapshot?.close();await browser.close();}
});
