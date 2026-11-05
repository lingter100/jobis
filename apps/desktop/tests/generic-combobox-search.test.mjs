import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {selectGenericCombobox} from '../src/generic-combobox.mjs';

const executablePath=process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url));
const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
function form(mode){return `<form action="/save" method="post"><label>School<input id="q" value="Synthetic School" role="combobox" aria-controls="choices" aria-expanded="false"></label>
 <div id="choices" role="listbox" hidden><button type="button" role="option">Synthetic School</button></div>
 <button type="submit" aria-controls="choices">Search</button>
 ${mode==='button'?'<button type="button" id="open" aria-controls="choices">Open suggestions</button>':''}
 <script>
 window.inputs=0;window.enters=0;window.selected=0;window.submits=0;
 const q=document.querySelector('#q'),list=document.querySelector('#choices');
 const show=()=>{list.hidden=false;q.setAttribute('aria-expanded','true')};
 q.addEventListener('input',()=>window.inputs++);document.querySelector('form').addEventListener('submit',()=>window.submits++);
 document.querySelector('[role=option]').onclick=()=>{window.selected++;list.hidden=true;q.setAttribute('aria-expanded','false')};
 document.querySelector('#open')?.addEventListener('click',show);
 q.onkeydown=event=>{
  if(event.key==='ArrowDown'&&${JSON.stringify(mode)}==='arrow'){event.preventDefault();show();}
  if(event.key!=='Enter')return;window.enters++;
  if(${JSON.stringify(mode)}==='native')return;
  event.preventDefault();
  if(${JSON.stringify(mode)}==='enter')show();
  if(${JSON.stringify(mode)}==='direct')q.form.submit();
  if(${JSON.stringify(mode)}==='request')q.form.requestSubmit();
  if(${JSON.stringify(mode)}==='fetch')fetch('/save',{method:'POST',body:q.value}).catch(()=>{});
 };
 </script></form>`;}

test('기존 검색어는 재입력 없이 연결 목록을 ArrowDown·명시 버튼·읽기 전용 Enter로 연다',{timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath});
 try{for(const mode of ['arrow','button','enter']){
  const page=await browser.newPage();let writes=0,snapshot;
  await page.route('https://example.com/**',route=>{if(route.request().method()!=='GET')writes++;return route.fulfill({contentType:'text/html',body:form(mode)});});
  try{await page.goto('https://example.com/form');snapshot=await captureGenericActionPage(page,scope);
   const target=[...snapshot.targets.values()].find(row=>row.meta.role==='combobox');
   const selection=await selectGenericCombobox({target,text:'Synthetic School',check:async()=>{}});
   assert.equal(selection.labelVerified,true);assert.equal(selection.serverCodeVerified,false);
   assert.deepEqual(await page.evaluate(()=>({inputs:window.inputs,selected:window.selected,submits:window.submits,value:document.querySelector('#q').value})),
    {inputs:0,selected:1,submits:0,value:'Synthetic School'});
   assert.equal(await page.evaluate(()=>window.enters),mode==='enter'?1:0);assert.equal(writes,0);
  }finally{await snapshot?.close();await page.close();}
 }}finally{await browser.close();}
});

test('검색 Enter의 native·직접 submit·requestSubmit·fetch POST는 전송과 선택을 막는다',{timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath});
 try{for(const mode of ['native','direct','request','fetch']){
  const page=await browser.newPage();let writes=0,snapshot;
  await page.route('https://example.com/**',route=>{if(route.request().method()!=='GET')writes++;return route.fulfill({contentType:'text/html',body:form(mode)});});
  try{await page.goto('https://example.com/form');snapshot=await captureGenericActionPage(page,scope);
   const target=[...snapshot.targets.values()].find(row=>row.meta.role==='combobox');
   await assert.rejects(selectGenericCombobox({target,text:'Synthetic School',check:async()=>{}}),/SEARCH_SUBMISSION_BLOCKED/);
   assert.equal(writes,0);assert.equal(page.url(),'https://example.com/form');
   assert.deepEqual(await page.evaluate(()=>({inputs:window.inputs,selected:window.selected,value:document.querySelector('#q').value})),
    {inputs:0,selected:0,value:'Synthetic School'});
   assert.equal(await page.evaluate(()=>window.enters),1);
  }finally{await snapshot?.close();await page.close();}
 }}finally{await browser.close();}
});
