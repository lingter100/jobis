import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {reconnectGenericTarget} from '../src/generic-target-rebind.mjs';
import {genericHash} from '../src/generic-action-policy.mjs';

const launch=()=>chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
const context={allowedOrigin:'https://example.com',ownerId:'7',jobId:'cpu',siteSessionId:'session',assertCurrent:async()=>{}};
const card=index=>`<div class="any-card"><label>School<input name="school"></label><label>Start<input name="start"></label></div>`;

test('일반 반복 카드의 독립 입력 집합을 구분하고 살아 있는 부모 안의 교체 제어만 읽기 연결한다',{timeout:15000},async()=>{
  const browser=await launch(),page=await browser.newPage(),coverage=createGenericCoverage();let snapshot,next;
  try{
    await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html',body:`<fieldset><legend>Education</legend>${card(0)}${card(1)}</fieldset>`}));
    await page.goto('https://example.com/form');snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,1);
    const schools=[...snapshot.targets.values()].filter(row=>row.meta.name==='School');
    assert.notEqual(coverage.scope(snapshot,schools[0].element.ref),coverage.scope(snapshot,schools[1].element.ref));
    assert.equal(coverage.summary().ambiguousFields,0);
    const target=schools[0],key=coverage.field(snapshot,target.element.ref).fieldKey;
    await target.handle.fill('Approved original');
    await target.handle.evaluate(element=>{const clone=element.cloneNode();clone.value=element.value;element.replaceWith(clone);});
    await reconnectGenericTarget(page,snapshot,target);assert.equal(await target.handle.inputValue(),'Approved original');
    await coverage.receipt(snapshot,{verified:true,elementRef:target.element.ref,operationId:'a'.repeat(64),materialRef:'profile:school',sourceSha256:genericHash('Approved original')});
    next=await captureGenericActionPage(page,context);await coverage.observe(next,2);
    assert.equal(coverage.currentFields(next).find(row=>row.status==='confirmed').fieldKey,key);
    assert.equal(coverage.summary().observedFields,4);
    // 전체 카드가 바뀌면 값/위치가 같아도 부모 신원으로 소급 승격하지 않는다.
    await target.handle.evaluate(element=>{const parent=element.closest('div');parent.replaceWith(parent.cloneNode(true));});
    await assert.rejects(reconnectGenericTarget(page,snapshot,target),/REBOUND_TARGET_MISSING/);
    assert.equal(await page.locator('input').nth(2).inputValue(),'');
  }finally{await next?.close();await snapshot?.close();await coverage.close();await browser.close();}
});

test('반복 name 경로는 첫 카드의 범위 증거로 쓰고 단일 동명 라벨은 임의 그룹으로 만들지 않는다',{timeout:10000},async()=>{
  const browser=await launch(),page=await browser.newPage(),coverage=createGenericCoverage();let snapshot;
  try{
    await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html',body:'<section><div><label>School<input name="education[0].school"></label><label>Start<input name="education[0].start"></label></div></section><div><label>Other<input></label></div><div><label>Other<input></label></div>'}));
    await page.goto('https://example.com/form');snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,1);
    const school=[...snapshot.targets.values()].find(row=>row.meta.name==='School'),start=[...snapshot.targets.values()].find(row=>row.meta.name==='Start');
    assert.ok(coverage.scope(snapshot,school.element.ref));assert.equal(coverage.scope(snapshot,school.element.ref),coverage.scope(snapshot,start.element.ref));
    const others=[...snapshot.targets.values()].filter(row=>row.meta.name==='Other');
    assert.ok(others.every(row=>coverage.scope(snapshot,row.element.ref)===null));
    assert.equal(coverage.summary().ambiguousFields,2);
    assert.equal(JSON.stringify(coverage.state).includes('education[0]'),false);
  }finally{await snapshot?.close();await coverage.close();await browser.close();}
});
