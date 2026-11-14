import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';

// 실제 채용 사이트에서 본 구조: label에 for가 없고 입력칸이 label 밖의 형제 영역에 있다(2026-11-13 토스 지원서의 이메일·전화번호).
test('for·ARIA 없이 가까이 놓인 label을 입력칸의 이름으로 읽되, 어느 칸의 이름인지 모호하면 읽지 않는다',{timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const context=await browser.newContext(),page=await context.newPage();let snapshot;
 const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
 try{
  await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:`
   <div class="field"><label>이메일</label><div class="box"><input type="text" id="email"></div></div>
   <div class="field"><label>전화번호</label><div><div><input type="text" id="phone"></div></div></div>
   <div class="field"><label>이름</label><div><input type="text" id="last" placeholder="성"><input type="text" id="first" placeholder="이름"></div></div>
   <div class="field"><label>보이는 제목</label><label>두 번째 제목</label><input type="text" id="two"></div>
   <div class="field"><label for="other">다른 칸의 제목</label><input type="text" id="mine"><input type="text" id="other" hidden></div>
   <div class="field"><label hidden>숨긴 제목</label><input type="text" id="hiddenLabel"></div>
   <div class="field"><label>자기소개</label><textarea id="intro"></textarea></div>
   <div class="field"><label data-ui-label-required-state="">회사명</label><div><input type="text" id="company"></div></div>
   <div class="field"><label data-required="false">별명</label><div><input type="text" id="nick"></div></div>
   <label data-ui-label-required-state="" for="route">지원 경로</label><button id="route" role="combobox" aria-expanded="false">선택</button>`}));
  await page.goto('https://example.com/form');
  snapshot=await captureGenericActionPage(page,scope);
  const nameOf=async id=>{
   for(const target of snapshot.targets.values())if(await target.handle.evaluate((element,expected)=>element.id===expected,id))return target.meta.name;
   return undefined;
  };
  assert.equal(await nameOf('email'),'이메일');
  assert.equal(await nameOf('phone'),'전화번호');
  assert.equal(await nameOf('intro'),'자기소개');
  // 필수 표시가 이름표의 속성에만 있어도 필수로 읽는다. 표시가 없거나 false면 선택 칸이다.
  const requiredOf=async id=>{
   for(const target of snapshot.targets.values())if(await target.handle.evaluate((element,expected)=>element.id===expected,id))return target.meta.required;
   return undefined;
  };
  assert.equal(await requiredOf('company'),true);
  assert.equal(await requiredOf('route'),true);
  assert.equal(await requiredOf('nick'),false);
  assert.equal(await requiredOf('email'),false);
  // 한 제목 아래 칸이 둘이면 제목을 어느 칸에도 붙이지 않는다. 각 칸의 안내 문구는 그대로 쓴다.
  assert.equal(await nameOf('last'),'성');
  assert.equal(await nameOf('first'),'이름');
  // label이 둘이거나, 다른 칸에 연결돼 있거나, 숨겨져 있으면 이름으로 쓰지 않는다.
  assert.notEqual(await nameOf('two'),'보이는 제목');
  assert.notEqual(await nameOf('mine'),'다른 칸의 제목');
  assert.notEqual(await nameOf('hiddenLabel'),'숨긴 제목');
 }finally{await snapshot?.close();await browser.close();}
});
