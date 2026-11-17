import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { pickAddressFromSearch,genericAddressKey } from '../src/generic-address-search.mjs';
import { captureGenericActionPage,assertGenericSnapshot } from '../src/generic-action-observer.mjs';

// 그리팅 주소 찾기를 본뜬 화면(2026-11-16 확인): 읽기 전용 우편번호·주소 칸, '주소 찾기' 단추, 화면 안 검색 창(role=dialog),
// 결과 줄은 주소와 다섯 자리 우편번호를 담고 누르면 두 칸을 함께 채운 뒤 창이 닫힌다. Escape로는 닫히지 않는다.
const html=`<form>
  <div role="group"><label>현주소 *</label><div>
    <input placeholder="우편번호" readonly id="zip"><button type="button" id="find">주소 찾기</button>
    <input placeholder="주소" readonly id="addr"><input placeholder="상세주소" id="detail"></div></div>
  <label>이름<input></label><label>이메일<input></label>
  <div id="host"></div>
</form>
<script>
const data=[['경기도 성남시 분당구 판교역로 235','13494'],['경기도 성남시 분당구 판교역로 231','13494'],['서울특별시 강남구 테헤란로 152','06236']];
const host=document.getElementById('host');
document.getElementById('find').addEventListener('click',()=>{
  host.innerHTML='<div role="dialog"><button type="button" aria-label="close" id="x"></button><h2>주소 검색</h2><input type="search" placeholder="도로명, 지번, 건물명"><div id="list"></div></div>';
  host.querySelector('#x').addEventListener('click',()=>{host.innerHTML='';});
  host.querySelector('input').addEventListener('keydown',event=>{
    if(event.key!=='Enter')return;event.preventDefault();
    const query=event.target.value.replace(/\\s+/g,'');
    const found=data.filter(row=>row[0].replace(/\\s+/g,'').includes(query.replace(/^경기(?!도)/,'경기도'))||query.includes('판교역로')&&row[0].includes('판교역로'));
    host.querySelector('#list').innerHTML=found.map((row,index)=>'<div class="row" data-index="'+data.indexOf(row)+'"><span>'+row[0].split(' ').pop()+'</span><div>'+row[0]+'<span>주소</span></div><div>'+row[1]+'<span>우편번호</span></div></div>').join('');
    for(const node of host.querySelectorAll('.row'))node.addEventListener('click',()=>{const row=data[Number(node.dataset.index)];
      document.getElementById('addr').value=row[0];document.getElementById('zip').value=row[1];host.innerHTML='';});
  });
});
</script>`;

test('주소 찾기로만 받는 주소 칸을 넣을 수 있는 칸으로 읽고 승인한 주소와 같은 결과를 고른다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const page=await browser.newPage(),origin='https://example.com';let snapshot;
  try{
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:html}));await page.goto(origin+'/form');
    snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'7',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{}});
    // 주소 칸만 넣을 수 있는 칸이 되고 우편번호 칸은 읽기 전용 그대로다. 실행 직전 검사를 통과한다.
    const rows=snapshot.observation.elements.filter(row=>['우편번호','주소','상세주소'].includes(row.name));
    assert.deepEqual(rows.map(row=>[row.name,row.readonly]),[['우편번호',true],['주소',false],['상세주소',false]]);
    await assertGenericSnapshot(page,snapshot,snapshot.targets.get(rows[1].ref));
    await snapshot.close();snapshot=null;
    const field=await page.$('#addr');
    // 시·도 줄임 표기와 띄어쓰기 차이는 같은 주소로 본다. 결과가 여럿이어도 같은 주소 하나만 고른다.
    assert.equal(await pickAddressFromSearch(page,field,'경기 성남시 분당구 판교역로 235'),'경기도 성남시 분당구 판교역로 235');
    assert.deepEqual(await page.$$eval('#zip,#addr',list=>list.map(element=>element.value)),['13494','경기도 성남시 분당구 판교역로 235']);
    assert.equal(genericAddressKey('서울 강남구  테헤란로 152'),genericAddressKey('서울특별시 강남구 테헤란로 152'));
    // 같은 결과가 없으면 아무것도 누르지 않고 창을 닫는다. 넣어 둔 값은 그대로다.
    await assert.rejects(pickAddressFromSearch(page,field,'경기도 성남시 분당구 판교역로 999'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'});
    assert.equal(await page.locator('[role="dialog"]').count(),0);
    assert.equal(await field.evaluate(element=>element.value),'경기도 성남시 분당구 판교역로 235');
  }finally{await snapshot?.close();await browser.close();}
});
