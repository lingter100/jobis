import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';

// 실제 채용 양식에서 본 구조(2026-11-15 그리팅 모두닥 '공고를 처음 접한 곳'): 필수 표시는 묶음 이름표에만 있고 라디오에는 없다.
test('묶음 이름표가 필수인 라디오는 고르기 전에만 필수로 읽고 같은 묶음 표식을 남긴다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const page=await browser.newPage(),origin='https://example.com';let snapshot;
  const html=`<form>
    <div role="group"><label data-required="">공고를 처음 접한 곳</label><div>
      <label><input type="radio" name="path">채용 사이트</label><label><input type="radio" name="path">지인 추천</label></div></div>
    <div role="group"><label data-required="">병역</label><div>
      <label><input type="radio" name="mil" checked>군필</label><label><input type="radio" name="mil">미필</label></div></div>
    <div role="group"><label>뉴스레터</label><div>
      <label><input type="radio" name="news">받기</label><label><input type="radio" name="news">받지 않기</label></div></div>
    <div role="group"><label data-required="">이력서</label><div role="radiogroup" id="mode">
      <button type="button" role="radio" aria-checked="false">파일</button><button type="button" role="radio" aria-checked="false">URL</button></div>
      <input type="file"></div></form>`;
  try{
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:html}));await page.goto(origin+'/form');
    snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'7',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{}});
    const rows=[...snapshot.targets.values()].filter(target=>target.meta.role==='radio'||target.meta.type==='radio')
      .map(target=>[target.meta.name,target.meta.required,target.meta.choiceGroup]);
    assert.deepEqual(rows,[
      ['채용 사이트',true,'name:path'],['지인 추천',true,'name:path'],
      // 이미 하나를 고른 묶음은 나머지 선택지를 빈 필수 칸으로 남기지 않는다.
      ['군필',false,'name:mil'],['미필',false,'name:mil'],
      ['받기',false,'name:news'],['받지 않기',false,'name:news'],
      // 파일 칸이 함께 든 묶음의 이름표는 파일 칸의 것이다.
      ['파일',false,'rg:mode'],['URL',false,'rg:mode']]);
  }finally{await snapshot?.close();await browser.close();}
});

// 지원서 양식이 있는 화면에서는 머리말 메뉴 링크를 행동 후보로 내놓지 않는다(2026-11-15 그리팅 다우데이타: 머리말 'Apply'를 눌러 작업이 끝남).
test('양식이 있는 화면의 머리말 메뉴 링크는 후보에서 빼고 양식이 없는 화면의 링크는 둔다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const page=await browser.newPage(),origin='https://example.com';
  const header='<header><nav><ul><li><a href="/about">About</a></li><li><a href="/apply">Apply</a></li></ul></nav><a href="/login">로그인</a></header>';
  const names=async body=>{
    await page.unroute(origin+'/**').catch(()=>{});
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body}));await page.goto(origin+'/form');
    const snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'7',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{}});
    try{return snapshot.observation.elements.map(row=>row.name);}finally{await snapshot.close();}
  };
  try{
    assert.deepEqual(await names(header+'<form><label>이름<input></label><label>이메일<input></label><label>연락처<input></label><button type="button">임시저장</button></form>'),
      ['이름','이메일','연락처','임시저장']);
    assert.deepEqual(await names(header+'<main><a href="/apply/1">지원하기</a></main>'),['About','Apply','로그인','지원하기']);
  }finally{await browser.close();}
});
