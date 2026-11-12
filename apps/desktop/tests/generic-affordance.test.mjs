import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('역할 없는 클릭·키보드 제어를 관찰하되 편집 원문·컨테이너·불명확 동작은 구분한다',{timeout:15000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const context=await browser.newContext(),page=await context.newPage();let policy,snapshot,authorizes=0;
 const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
 try{
  await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:`<script>window.clicked=0</script>
   <div onclick="window.clicked++"><span>세부 항목 열기</span></div><div tabindex="0" id="keyboard">연락처 단계</div>
   <div tabindex="0" aria-label="원문 컨테이너"><textarea aria-label="기존 답변">private original textarea</textarea></div>
   <div contenteditable="true" tabindex="0" aria-label="경력 설명">private rich original</div>
   <div tabindex="-1">프로그램 초점</div><div hidden onclick="window.clicked++">숨긴 제어</div>
   <div aria-disabled="true" onclick="window.clicked++">꺼진 제어</div>
   <select><option value="ko" selected>한국어</option><option value="en">English</option></select>
   <div onclick="window.clicked++" style="width:20px;height:20px"></div><div onclick="window.clicked++">최종 제출</div>
   <script>keyboard.addEventListener('click',()=>window.clicked++);</script>`}));
  await page.goto('https://example.com/form');
  policy=await createGenericActionPolicy({context,page,allowedOrigin:scope.allowedOrigin,assertCurrent:async()=>{},assertPublicUrl:async url=>assert.equal(new URL(url).origin,scope.allowedOrigin),
   authorize:async plan=>{authorizes++;return{leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+10000).toISOString()};}});
  const read=async()=>{await snapshot?.close();snapshot=await captureGenericActionPage(page,scope);return snapshot;};
  await read();const names=snapshot.observation.elements.map(item=>item.name);
  assert.ok(names.includes('세부 항목 열기'),JSON.stringify(names));assert.ok(names.includes('연락처 단계'));
  assert.ok(!names.includes('원문 컨테이너')&&!names.includes('프로그램 초점')&&!names.includes('숨긴 제어')&&!names.includes('꺼진 제어'));
  assert.ok(names.includes('경력 설명')&&names.includes('기존 답변'));
  // 이름·묶음 제목이 없는 선택 입력칸(언어 선택 등)은 입력 후보로 내놓지 않는다.
  assert.equal(snapshot.observation.elements.some(item=>item.tag==='select'),false);
  assert.equal(JSON.stringify(snapshot.observation).includes('private'),false);
  const click=target=>executeGenericAction({page,snapshot,action:{action:'click',element_ref:target.element.ref},checkAction:plan=>policy.checkAction(plan),
   journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  for(const name of ['세부 항목 열기','연락처 단계']){await read();const result=await click([...snapshot.targets.values()].find(target=>target.meta.name===name));
   assert.equal(result.status,'action_dispatched');assert.equal(result.network.writeRequests,0);}
  // 이름 없는 제어는 어떤 동작인지 알 수 없어 클릭 후보로 내놓지 않는다.
  await read();assert.equal([...snapshot.targets.values()].some(target=>target.meta.genericInteraction&&!target.meta.name),false);
  await read();await assert.rejects(click([...snapshot.targets.values()].find(target=>target.meta.name==='최종 제출')),/COMMIT_OR_AUTH_BLOCKED/);
  assert.equal(authorizes,2);assert.equal(await page.evaluate(()=>window.clicked),2);
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
