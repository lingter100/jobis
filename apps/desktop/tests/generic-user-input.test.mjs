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
test('말풍선 항목에 칸이 속한 묶음·입력 형식·묻는 이유를 덧붙이고 칸 이름에 이미 있는 묶음은 뺀다',async()=>{
  const {genericNeedDetail}=await import('../src/generic-user-input.mjs');
  assert.deepEqual(genericNeedDetail({label:'첨부파일을 추가하거나 URL을 입력해주세요.',status:'ambiguous'},{context:' 포트폴리오 ',description:'',type:'url'},null),
    {context:'포트폴리오',hint:'https://로 시작하는 주소',reason:'ambiguous'});
  assert.deepEqual(genericNeedDetail({label:'학력 1 대학교 전공 1 석차값',status:'unavailable'},{context:'학력 1 대학교',type:'text'},{protocolBinding:{complex:{mode:'number'}}}),
    {hint:'숫자만',reason:'missing'});
  assert.deepEqual(genericNeedDetail({label:'1. 지원 동기',status:'ambiguous'},{context:'자기소개서',type:'textarea'},{protocolBinding:{question:{minLength:100,maxLength:1000}}}),
    {context:'자기소개서',hint:'100~1000자',reason:'ambiguous'});
});
// 필수 표시가 묶음 이름표에만 있는 라디오 묶음(2026-11-15 그리팅 모두닥 '공고를 처음 접한 곳')은 선택지마다 묻지 않고 묶음 하나로 묻는다.
test('라디오 묶음은 선택형 질문 하나로 묻고 답과 같은 선택지를 누른다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const page=await browser.newPage();
    await page.setContent(`<div role="group"><label data-required="">공고를 처음 접한 곳</label><div>
      <label><input type="radio" name="q" id="r1">채용 사이트</label><label><input type="radio" name="q" id="r2">지인 추천</label></div></div>
      <input type="radio" name="done" id="d1" checked><input type="radio" name="done" id="d2">`);
    const fields=[
      {fieldKey:'k1',elementRef:'e1',label:'채용 사이트',required:true,kind:'field',status:'unavailable'},
      {fieldKey:'k2',elementRef:'e2',label:'지인 추천',required:true,kind:'field',status:'unavailable'},
      {fieldKey:'k3',elementRef:'e3',label:'예',required:false,kind:'field',status:'ambiguous'},
      {fieldKey:'k4',elementRef:'e4',label:'아니오',required:false,kind:'field',status:'unprocessed'},
    ];
    const frame={};
    const radio=async(id,name,group,state,context)=>({handle:await page.$(id),frame,meta:{tag:'input',type:'radio',role:'radio',name,context,choiceGroup:group,state}});
    const targets=new Map([['e1',await radio('#r1','채용 사이트','name:q',false,'공고를 처음 접한 곳')],['e2',await radio('#r2','지인 추천','name:q',false,'공고를 처음 접한 곳')],
      ['e3',await radio('#d1','예','name:done',true,'확인')],['e4',await radio('#d2','아니오','name:done',false,'확인')]]);
    const snapshot={targets};
    const coverage={currentFields:()=>fields.map(row=>({...row})),identityAmbiguous:()=>false,
      markUserFilled:(_snapshot,ref)=>{fields.find(row=>row.elementRef===ref).status='user_filled';}};
    const items=genericNeedsInputItems(snapshot,coverage);
    // 이미 하나를 고른 묶음(done)은 묻지 않는다.
    assert.deepEqual(items.map(item=>[item.fieldKey,item.label,item.kind,item.required,item.options]),[['k1','공고를 처음 접한 곳','select',true,['채용 사이트','지인 추천']]]);
    assert.equal(await applyGenericUserInputs({page,snapshot,coverage,inputs:[{fieldKey:'k1',text:'없는 선택지'}]}),0);
    assert.equal(await applyGenericUserInputs({page,snapshot,coverage,inputs:[{fieldKey:'k1',text:'지인 추천'}]}),1);
    assert.equal(await page.$eval('#r2',element=>element.checked),true);
    assert.deepEqual(fields.map(row=>row.status),['user_filled','user_filled','ambiguous','unprocessed']);
  }finally{await browser.close();}
});
// 체크 칸이 글 상자로 나와 무엇을 적어도 넣지 못했다(2026-11-15). '예/아니오' 선택으로 묻고 답대로 체크하거나 푼다.
test('체크 칸은 예/아니오 선택으로 묻고 답대로 체크한다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const page=await browser.newPage();
    await page.setContent(`<label><input type="checkbox" id="c1">해외 근무 가능</label><label><input type="checkbox" id="c2" checked>야간 근무 가능</label>`);
    const fields=[
      {fieldKey:'k1',elementRef:'e1',label:'해외 근무 가능',required:true,kind:'field',status:'unavailable'},
      {fieldKey:'k2',elementRef:'e2',label:'야간 근무 가능',required:false,kind:'field',status:'ambiguous'},
    ];
    const box=async id=>({handle:await page.$(id),frame:{},meta:{tag:'input',type:'checkbox',role:'checkbox'}});
    const snapshot={targets:new Map([['e1',await box('#c1')],['e2',await box('#c2')]])};
    const coverage={currentFields:()=>fields.map(row=>({...row})),identityAmbiguous:()=>false,
      markUserFilled:(_snapshot,ref)=>{fields.find(row=>row.elementRef===ref).status='user_filled';}};
    assert.deepEqual(genericNeedsInputItems(snapshot,coverage).map(item=>[item.fieldKey,item.kind,item.options]),[['k1','select',['예','아니오']],['k2','select',['예','아니오']]]);
    assert.equal(await applyGenericUserInputs({page,snapshot,coverage,inputs:[{fieldKey:'k1',text:'가능'}]}),0);
    assert.equal(await applyGenericUserInputs({page,snapshot,coverage,inputs:[{fieldKey:'k1',text:'예'},{fieldKey:'k2',text:'아니오'}]}),2);
    assert.deepEqual(await page.$$eval('input',list=>list.map(element=>element.checked)),[true,false]);
    assert.deepEqual(fields.map(row=>row.status),['user_filled','user_filled']);
  }finally{await browser.close();}
});
