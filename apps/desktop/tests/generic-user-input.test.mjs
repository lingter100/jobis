import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {applyGenericUserInputs,genericNeedsInputItems} from '../src/generic-user-input.mjs';

// 다람쥐 말풍선에서 준 값을 일반 선택 목록·글자 칸·버튼형 맞춤 목록(윈스 '관계' 형태)에 넣는다(2026-11-13).
test('말풍선 입력값을 선택 목록·글자 칸·버튼형 목록에 넣고 보이는 값만 사용자 입력으로 표시한다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const page=await browser.newPage();
    await page.setContent(`
      <select id="native"><option value="">선택</option><option value="a">클라우드 보안관제</option><option value="b">보안 분석</option></select>
      <input id="text">
      <button id="custom" role="combobox" aria-expanded="false" onclick="document.getElementById('list').hidden=false">선택안함</button>
      <ul id="list" hidden><li onclick="document.getElementById('custom').textContent='모';this.parentNode.hidden=true"><span>모</span></li>
        <li onclick="document.getElementById('custom').textContent='부';this.parentNode.hidden=true">부</li></ul>`);
    const fields=[
      {fieldKey:'k1',elementRef:'e1',label:'지원분야',required:true,kind:'field',status:'ambiguous'},
      {fieldKey:'k2',elementRef:'e2',label:'영문이름',required:false,kind:'field',status:'ambiguous'},
      {fieldKey:'k3',elementRef:'e3',label:'관계',required:false,kind:'field',status:'ambiguous'},
    ];
    const targets=new Map([
      ['e1',{handle:await page.$('#native'),meta:{tag:'select',options:[{label:'클라우드 보안관제'},{label:'보안 분석'}]}}],
      ['e2',{handle:await page.$('#text'),meta:{tag:'input'}}],
      ['e3',{handle:await page.$('#custom'),meta:{tag:'button',role:'combobox',options:[]},protocolBinding:{basic:{options:[{label:'모'},{label:'부'}]}}}],
    ]);
    const snapshot={targets};
    const coverage={currentFields:()=>fields.map(row=>({...row})),identityAmbiguous:()=>false,
      markUserFilled:(_snapshot,ref)=>{fields.find(row=>row.elementRef===ref).status='user_filled';}};
    const items=genericNeedsInputItems(snapshot,coverage);
    assert.deepEqual(items.map(item=>[item.label,item.kind,item.options]),[
      ['지원분야','select',['클라우드 보안관제','보안 분석']],['영문이름','text',[]],['관계','select',['모','부']]]);
    const applied=await applyGenericUserInputs({page,snapshot,coverage,inputs:[
      {fieldKey:'k1',text:'클라우드 보안관제'},{fieldKey:'k2',text:'Taemin Kim'},{fieldKey:'k3',text:'모'},
      // 사이트 선택지에 없는 값은 넣지 않는다.
      {fieldKey:'k1',text:'없는 분야'}]});
    assert.equal(applied,3);
    assert.equal(await page.$eval('#native',element=>element.selectedOptions[0].label),'클라우드 보안관제');
    assert.equal(await page.inputValue('#text'),'Taemin Kim');
    assert.equal((await page.textContent('#custom')).trim(),'모');
    assert.deepEqual(fields.map(row=>row.status),['user_filled','user_filled','user_filled']);
  }finally{await browser.close();}
});
