import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage,assertGenericSnapshot} from '../src/generic-action-observer.mjs';

test('단일 파일의 복제 제목은 숨김 선택기를 노출하고 같은 선택 버튼만 중복 후보에서 제외한다',async()=>{
 const browser=await chromium.launch({headless:true});let snapshot;
 const box=(title,inside,extra='')=>`<section ${extra}><span aria-hidden="true" hidden>${title}</span><div><p>${title}</p><span>*</span></div><div>${inside}</div></section>`;
 try{
  const page=await browser.newPage();await page.route('https://example.com/**',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:
   box('Transcript','<input type="file" hidden><button>첨부파일 추가</button>')+
   box('Graduation','<input type="file" hidden><p>saved.pdf</p>')+
   box('Mixed','<input type="file" hidden><input placeholder="URL"><button>첨부파일 추가</button>')+
   box('Hidden','<input type="file" hidden><button>첨부파일 추가</button>','hidden')+
   box('Multiple','<input type="file" hidden><input type="file" hidden><button>첨부파일 추가</button>')+
   box('Other action','<input type="file" hidden><button>다음</button>')}));
  await page.goto('https://example.com/form');
  snapshot=await captureGenericActionPage(page,{allowedOrigin:'https://example.com',ownerId:'test',jobId:'test',siteSessionId:'test',assertCurrent:async()=>{}});
  assert.deepEqual(snapshot.observation.elements.filter(e=>e.type==='file').map(e=>e.name),['Transcript','Graduation','Other action']);
  assert.equal(snapshot.observation.elements.filter(e=>e.name==='첨부파일 추가').length,2);
  assert.ok(snapshot.observation.elements.find(e=>e.name==='다음'));
  const target=[...snapshot.targets.values()].find(t=>t.meta.name==='Transcript');assert.equal(target.meta.required,true);
  await target.handle.setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('fixture')});
  assert.equal(await target.handle.evaluate(e=>e.files[0].name),'synthetic.pdf');
 }finally{await snapshot?.close();await browser.close();}
});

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

test('숨긴 파일 입력은 보이는 단일 첨부 영역에 연결하고 다른 입력·숨긴 영역·중복 제목은 제외한다',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const page=await browser.newPage();let snapshot;
 const region=(id,body,extra='')=>`<div tabindex="0" ${extra}><p>필수</p><div><p>4:5 비율 이미지</p></div>${body}<input id="${id}" type="file" style="display:none"></div>`;
 try{
  await page.route('https://example.com/**',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:
   region('photo','<div><p>사진 등록</p></div>')+
   region('cv','<span>Upload document</span>')+
   region('hidden','<p>파일 첨부</p>','hidden')+
   region('multi','<p>파일 첨부</p><input type="file" style="display:none">')+
   region('unrelated','<p>파일 첨부</p><input aria-label="Name">')+
   region('ambiguous','<p>사진 등록</p><p>서류 첨부</p>')+
   '<label>원래 라벨<input type="file" style="display:none"></label>'}));
  await page.goto('https://example.com/form');
  snapshot=await captureGenericActionPage(page,{allowedOrigin:'https://example.com',ownerId:'test',jobId:'test',siteSessionId:'test',assertCurrent:async()=>{}});
  const files=[...snapshot.targets.values()].filter(t=>t.meta.type==='file');
  assert.deepEqual(files.map(t=>t.meta.name),['사진 등록','Upload document','원래 라벨']);
  assert.equal(files[0].meta.required,true);assert.match(files[0].meta.description,/4:5/);
  const target=files[0];await page.locator('#photo').evaluate(e=>e.parentElement.querySelectorAll('p')[2].textContent='다른 파일 첨부');
  await assert.rejects(assertGenericSnapshot(page,snapshot,target),/ELEMENT_CHANGED/);
 }finally{await snapshot?.close();await browser.close();}
});
