import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {applyGenericUserInputs,discoverGenericChoiceOptions,genericNeedsInputItems} from '../src/generic-user-input.mjs';

// 눌러야 선택지가 생기는 버튼형 목록(2026-11-14 토스 '채용 공고를 접한 경로'): 말풍선이 글 상자가 아니라 선택 목록을 보여 주도록
// 한 번 열어 선택지를 읽고 닫는다. 고르지는 않는다.
test('버튼형 선택 칸을 한 번 열어 선택지를 읽고 닫으며, 읽은 선택지로 사용자 답을 넣는다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const page=await browser.newPage();
    await page.setContent(`
      <button id="route" role="combobox" aria-expanded="false" aria-controls="list">선택해주세요</button>
      <div id="slot"></div>
      <input id="search" role="combobox">
      <script>
        let opens=0;const trigger=document.getElementById('route'),slot=document.getElementById('slot');
        const close=()=>{slot.innerHTML='';trigger.setAttribute('aria-expanded','false');};
        trigger.onclick=()=>{opens++;window.opens=opens;trigger.setAttribute('aria-expanded','true');
          slot.innerHTML='<div id="list" role="listbox">'+['Job sites 채용 사이트','지인 추천','기타','기타'].map(t=>'<div role="option">'+t+'</div>').join('')+'</div>';
          for(const option of slot.querySelectorAll('[role=option]'))option.onclick=()=>{trigger.textContent=option.textContent;close();};};
        document.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
      </script>`);
    const fields=[
      {fieldKey:'k1',elementRef:'e1',label:'채용 공고를 접한 경로',required:true,kind:'field',status:'unavailable'},
      {fieldKey:'k2',elementRef:'e2',label:'회사명',required:true,kind:'field',status:'ambiguous'},
    ];
    const targets=new Map([
      ['e1',{handle:await page.$('#route'),meta:{tag:'button',role:'combobox',options:[]}}],
      ['e2',{handle:await page.$('#search'),meta:{tag:'input',role:'combobox',options:[]}}],
    ]);
    const snapshot={targets};
    const coverage={currentFields:()=>fields.map(row=>({...row})),identityAmbiguous:()=>false,
      markUserFilled:(_snapshot,ref)=>{fields.find(row=>row.elementRef===ref).status='user_filled';}};
    assert.deepEqual(genericNeedsInputItems(snapshot,coverage)[0].options,[]);
    // 버튼형 칸 하나만 연다. 검색형 입력 칸은 열지 않는다.
    assert.equal(await discoverGenericChoiceOptions({page,snapshot,coverage}),1);
    // 같은 글자가 둘인 선택지는 뺀다. 목록은 닫혀 있고 아무것도 고르지 않았다.
    assert.deepEqual(genericNeedsInputItems(snapshot,coverage)[0].options,['Job sites 채용 사이트','지인 추천']);
    assert.equal(await page.getAttribute('#route','aria-expanded'),'false');
    assert.equal((await page.textContent('#route')).trim(),'선택해주세요');
    // 칸마다 한 번만 연다.
    assert.equal(await discoverGenericChoiceOptions({page,snapshot,coverage}),0);
    assert.equal(await page.evaluate(()=>window.opens),1);
    // 읽은 선택지에 없는 답은 넣지 않고, 있는 답은 넣는다.
    assert.equal(await applyGenericUserInputs({page,snapshot,coverage,inputs:[{fieldKey:'k1',text:'없는 경로'}]}),0);
    assert.equal(await applyGenericUserInputs({page,snapshot,coverage,inputs:[{fieldKey:'k1',text:'지인 추천'}]}),1);
    assert.equal((await page.textContent('#route')).trim(),'지인 추천');
    assert.equal(fields[0].status,'user_filled');
  }finally{await browser.close();}
});
