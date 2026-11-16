import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {selectGenericCombobox} from '../src/generic-combobox.mjs';

const executablePath=process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url));
const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
// 실제 채용 사이트에서 본 구조(2026-11-14 토스 회사명): 검색형 칸에 적으면 등록된 회사가 목록으로 뜨고,
// 맨 아래에 "현재 검색어로 입력" 선택지가 붙는다. 등록된 회사가 없으면 그 선택지 하나만 뜬다.
const form=known=>`<label>회사명<input id="q" role="combobox" aria-owns="box" aria-expanded="false" placeholder="회사명을 검색해주세요."></label>
 <div id="box" role="dialog" hidden><ul role="menu"></ul></div>
 <script>
 // 실제 사이트의 검색은 법인 표기를 떼고 찾는다('(주)안랩'으로 '주식회사 안랩'이 나온다).
 const bare=value=>value.split('(주)').join('').split('주식회사').join('').split(' ').join('');
 window.picked='';const q=document.querySelector('#q'),box=document.querySelector('#box'),list=box.querySelector('ul');
 q.addEventListener('input',()=>{list.innerHTML='';
  const rows=${JSON.stringify(known)}.filter(name=>q.value&&bare(name).includes(bare(q.value))).map(name=>[name,'<b>'+name+'</b><span> 사업자번호 0000000000</span>']);
  rows.push(['free','찾는 회사가 없으신가요? 현재 검색어로 회사명을 입력하려면 선택해 주세요.']);
  setTimeout(()=>{for(const [key,html] of rows){const li=document.createElement('li');li.setAttribute('role','option');li.innerHTML=html;
    li.onclick=()=>{window.picked=key;q.value=key==='free'?q.value:key;box.hidden=true;q.setAttribute('aria-expanded','false');};list.append(li);}
   box.hidden=false;q.setAttribute('aria-expanded','true');},150);});
 </script>`;

test('검색형 칸: 등록된 항목이 없고 "검색어 그대로 입력"만 뜨면 그것을 누르고, 다른 항목이 함께 뜨면 누르지 않는다',{timeout:30000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath});
 const run=async(known,text)=>{
  const page=await browser.newPage();let snapshot;
  await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:form(known)}));
  try{await page.goto('https://example.com/form');snapshot=await captureGenericActionPage(page,scope);
   const target=[...snapshot.targets.values()].find(row=>row.meta.role==='combobox');
   let result,error;
   try{result=await selectGenericCombobox({target,text,check:async()=>{}});}catch(caught){error=caught.code??caught.message;}
   return {result,error,...await page.evaluate(()=>({picked:window.picked,value:document.querySelector('#q').value}))};
  }finally{await snapshot?.close();await page.close();}
 };
 try{
  // 목록에 없는 회사: 검색어 그대로 넣는 선택지를 눌러 승인 원문이 그대로 들어간다.
  const fresh=await run(['다른회사(주)'],'예시소프트(가상 회사)');
  assert.equal(fresh.picked,'free');assert.equal(fresh.value,'예시소프트(가상 회사)');assert.equal(fresh.result.labelVerified,true);
  // 이름이 같은 등록 회사가 있으면 그 회사를 고른다.
  const listed=await run(['예시소프트'],'예시소프트');
  assert.equal(listed.picked,'예시소프트');assert.equal(listed.value,'예시소프트');
  // 비슷한 등록 회사만 있으면(대표 이름이 다름) 임의로 새로 넣지 않고 사용자에게 넘긴다.
  const similar=await run(['예시소프트(주)'],'예시소프트');
  assert.equal(similar.picked,'');assert.equal(similar.error,'PC_GENERIC_OPTION_REQUIRES_USER');
  // 저장한 이름에 법인 표기가 있고 등록 회사와 법인 표기만 다르면 그 회사를 고르고, 사이트의 표기를 고른 글자로 돌려준다(2026-11-15 그리팅 회사명).
  const corporate=await run(['주식회사 예시소프트','(주)예시소프트홀딩스'],'(주)예시소프트');
  assert.equal(corporate.error,undefined);assert.equal(corporate.picked,'주식회사 예시소프트');assert.equal(corporate.result.projected,'주식회사 예시소프트');
 }finally{await browser.close();}
});
