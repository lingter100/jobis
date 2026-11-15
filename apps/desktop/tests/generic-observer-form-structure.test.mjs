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
      <input type="file"></div>
    <div role="group"><div>대학원</div><input aria-label="학교명"><input aria-label="전공"><input aria-label="평점">
      <div role="group"><label data-required="">입학구분</label><div>
        <label><input type="radio" name="grad">입학</label><label><input type="radio" name="grad">편입</label></div></div></div>
    <div role="group"><div>대학교</div><input aria-label="학교명" value="예시대학교"><input aria-label="전공"><input aria-label="평점">
      <div role="group"><label data-required="">입학구분</label><div>
        <label><input type="radio" name="univ">입학</label><label><input type="radio" name="univ">편입</label></div></div></div></form>`;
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
      ['파일',false,'rg:mode'],['URL',false,'rg:mode'],
      // 글 칸이 모두 빈 이력 묶음(쓰지 않는 대학원)의 라디오는 필수가 아니고, 값이 든 묶음(대학교)의 라디오는 필수다.
      ['입학',false,'name:grad'],['편입',false,'name:grad'],['입학',true,'name:univ'],['편입',true,'name:univ']]);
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
    // 양식이 없는 공고 화면: 본문에 같은 이름의 단추가 있으면 머리말의 같은 이름 링크는 후보에서 뺀다(2026-11-16 그리팅 오피앤 '지원하기').
    assert.deepEqual(await names('<header><nav><a href="/about">회사 소개</a><a href="/apply">지원하기</a></nav></header><main><h1>공고</h1><button type="button">지원하기</button></main>'),['회사 소개','지원하기']);
  }finally{await browser.close();}
});

// 이력 묶음의 '*' 칸은 그 묶음을 쓰고 있을 때만 필수다(2026-11-15 그리팅 다우데이타: 시험명을 넣은 어학 묶음의 '외국어 *'를 묻지 않음).
// 어학 묶음 안 작은 묶음('취득점수')의 칸에는 바깥 제목을 붙인다.
test('쓰고 있는 이력 묶음의 별표 칸만 필수로 읽고 어학 묶음 안 작은 묶음에 바깥 제목을 붙인다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const page=await browser.newPage(),origin='https://example.com';let snapshot;
  const field=(label,control)=>`<div role="group"><label>${label}${control}</label></div>`;
  const html=`<form>
    <div role="group"><div>공인외국어시험</div>${field('외국어 *','<select><option>선택</option><option>영어</option></select>')}${field('시험명 *','<input role="combobox" value="TOEIC">')}${field('등록번호','<input value="12345">')}
      <div role="group"><div>취득점수</div><input><input aria-label="만점기준"></div></div>
    <div role="group"><div>대학원</div>${field('학교명 *','<input role="combobox">')}${field('졸업구분 *','<select><option>선택</option></select>')}${field('주전공','<input role="combobox" value="주전공">')}</div>
    <div role="group"><div>프로젝트</div>${field('프로젝트명 *','<input>')}${field('근무처','<input>')}${field('참여역할','<input>')}</div>
    <div role="group"><div>외국어활용능력</div>${field('외국어 *','<select><option>선택</option></select>')}${field('회화수준 *','<select><option>선택</option></select>')}${field('작문수준 *','<select><option>선택</option></select>')}</div>
  </form>`;
  try{
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:html}));await page.goto(origin+'/form');
    snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'7',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{}});
    const rows=snapshot.observation.elements.map(row=>[row.name,row.context,row.required]);
    assert.deepEqual(rows,[['외국어 *','공인외국어시험',true],['시험명 *','공인외국어시험',true],['등록번호','공인외국어시험',false],
      ['','공인외국어시험 취득점수',false],['만점기준','공인외국어시험 취득점수',false],
      // 검색형 선택 칸의 기본 표시값만 있는 묶음(쓰지 않는 대학원)은 쓰는 묶음이 아니다.
      ['학교명 *','대학원',false],['졸업구분 *','대학원',false],['주전공','대학원',false],
      ['프로젝트명 *','프로젝트',false],['근무처','프로젝트',false],['참여역할','프로젝트',false],
      ['외국어 *','외국어활용능력',false],['회화수준 *','외국어활용능력',false],['작문수준 *','외국어활용능력',false]]);
  }finally{await snapshot?.close();await browser.close();}
});
