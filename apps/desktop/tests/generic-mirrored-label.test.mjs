import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage,assertGenericSnapshot} from '../src/generic-action-observer.mjs';

test('복제 제목과 보이는 제목의 일치로 날짜·라디오 문맥을 읽고 변경·모호한 제목을 거절한다',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const page=await browser.newPage();let snapshot;
 const box=(title,inner)=>`<div><span aria-hidden="true" style="display:none">${title}</span><div><p>${title}</p><span>*</span></div><div>${inner}</div></div>`;
 try{
  await page.route('https://example.com/**',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:
   box('Birth date','<div><div><div><input id="date" placeholder="YYYY.MM.DD"></div></div></div>')+
   box('Gender','<fieldset><legend></legend><label><input type="radio" name="gender">Male</label><label><input type="radio" name="gender">Female</label></fieldset>')+
   box('Multiple','<input placeholder="First"><input placeholder="Second">')+
   box('Untrusted','<input aria-label="Explicit title">')+
   '<div><span aria-hidden="true">Mismatch</span><div><p>Different</p></div><input placeholder="Fallback"></div>'}));
  await page.goto('https://example.com/form');
  snapshot=await captureGenericActionPage(page,{allowedOrigin:'https://example.com',ownerId:'test',jobId:'test',siteSessionId:'test',assertCurrent:async()=>{}});
  const rows=snapshot.observation.elements;
  assert.ok(rows.find(e=>e.name==='Birth date'&&e.required));
  assert.ok(rows.find(e=>e.name==='Male'&&e.context==='Gender'));
  assert.ok(rows.find(e=>e.name==='Female'&&e.context==='Gender'));
  assert.ok(rows.find(e=>e.name==='First'&&e.context==='Multiple'));
  assert.ok(rows.find(e=>e.name==='Explicit title'));
  assert.ok(rows.find(e=>e.name==='Fallback'));
  assert.ok(!rows.some(e=>['Mismatch','Different','Untrusted'].includes(e.name)));
  const target=[...snapshot.targets.values()].find(t=>t.meta.name==='Birth date');
  await page.locator('#date').evaluate(e=>e.closest('body').querySelector('p').textContent='Changed');
  await assert.rejects(assertGenericSnapshot(page,snapshot,target),/ELEMENT_CHANGED/);
 }finally{await snapshot?.close();await browser.close();}
});
