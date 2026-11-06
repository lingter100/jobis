import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposeFairyInterruptedDraft,resumeFairyInterruptedDraft,finishFairyInterruptedDraft} from '../src/fairy-interrupted-draft.mjs';
import {chromium} from 'playwright';
import {fairyHash,fairyTarget} from '../src/fairy-form.mjs';
import {recheckFairyStoredSelection} from '../src/fairy-search-recovery.mjs';
function fixture(){
 const group={id:8,title:'대학원',code:'graduate_school',formId:'graduate_school_8',desc:'합성',limitAppendCount:4,sections:[
  {id:80,title:'학교명',code:'school',formType:'textField',value:''},
  {id:81,title:'성적',code:'grade',formType:'radioGroup',value:'',options:[{label:'4.5점 만점',value:'G45',conditionalItems:[{id:82,title:'학점 기재',formType:'textField',value:'',attrs:{textFieldProps:{type:'number'}},rules:{min:{value:0},max:{value:4.5}}}]}]}]};
 const names=['graduate_school_8.0.sections.0.value','graduate_school_8.0.sections.1.value'];
 const refs=names.map(n=>'fairy'+fairyHash(n).slice(0,24));
 const materials=[['school','합성 대학원'],['gpaScale','4.5점 만점'],['gpa','4.1']].map(([key,text])=>({kind:'profile',materialRef:'profile:synthetic:'+key,text,sha256:fairyHash(text)}));
 const source={sourceHash:'c'.repeat(64),inputJobState:'needs_review',submissionAuthorized:false,materials,bindings:refs.map((ref,i)=>({fieldRef:ref,materialRef:materials[i].materialRef}))};
 const receipts=[{fieldRef:refs[0],materialRef:materials[0].materialRef,sha256:materials[0].sha256,inputVerified:true,persisted:false,submissionAuthorized:false}];
 return {source,receipts,target:fairyTarget('https://kimm.fairy.im/application/application-forms/81?page=1'),before:{principalSha256:'a'.repeat(64),form:{forms:[{code:'school',subCtgs:[group]}],pages:[{page_idx:1}],values:{},isSubmitted:false}}};
}
test('이전 영수증을 보존하고 미완료 라디오·조건부 숫자만 실행 대상으로 구분한다',()=>{
 const f=fixture(),original=structuredClone(f),p=proposeFairyInterruptedDraft(f);
 assert.equal(p.questions.length,3);assert.equal(p.recovery.fields.length,1);assert.deepEqual(p.private.entries.filter(e=>!e.recovered).map(e=>e.binding.mode),['radio','number']);
 assert.equal(p.before.formSha256,p.after.formSha256);assert.deepEqual(f,original);
 assert.equal(JSON.parse(p.private.body).btnMode,'tempSave');assert.equal(JSON.parse(p.private.body).graduate_school_8.length,1);
});
test('원본 변경·누락·잘못된 영수증·기존 행 생성 후에는 복구하지 않는다',()=>{
 for(const mutate of [f=>f.source.materials[0].text='변경',f=>f.receipts[0].sha256='d'.repeat(64),f=>f.receipts[0].persisted=true,
  f=>f.receipts.push({...f.receipts[0]}),f=>f.source.bindings[0].materialRef='other',f=>f.before.form.isSubmitted=true,
  f=>f.before.form.values.graduate_school_8=[structuredClone(f.before.form.forms[0].subCtgs[0])]]){
   const f=fixture();mutate(f);assert.throws(()=>proposeFairyInterruptedDraft(f));
 }
});
test('조건부 원본이 분량·범위를 어기면 보정하거나 잘라 넣지 않는다',()=>{
 const f=fixture();f.source.materials[2].text='5';f.source.materials[2].sha256=fairyHash('5');assert.throws(()=>proposeFairyInterruptedDraft(f),/NUMBER_INVALID/);
});

test('완료된 검색 선택은 원문·실제 코드 증거가 있어야 별도 해시로 복구한다',()=>{
 const f=fixture();Object.assign(f.before.form.forms[0].subCtgs[0].sections[0],{formType:'certificates',code:'certificate_name'});
 assert.throws(()=>proposeFairyInterruptedDraft(f),/SEARCH_RECHECK/);
 const ref=f.receipts[0].fieldRef;f.selectionProofs={[ref]:{value:f.source.materials[0].text,code:'SYNTHETIC_80',proofKind:'live_exact_choice'}};
 const plan=proposeFairyInterruptedDraft(f),field=plan.after.fields.find(v=>v.key==='fairy-'+ref.slice(5));
 assert.equal(field.siteSelectionSha256,fairyHash('SYNTHETIC_80'));assert.equal(plan.private.entries.filter(e=>e.recovered).length,1);
 assert.equal(JSON.parse(plan.private.body).graduate_school_8[0].sections[0].certificates_code,'SYNTHETIC_80');
 f.selectionProofs[ref].value='다른 원문';assert.throws(()=>proposeFairyInterruptedDraft(f),/SEARCH_RECHECK/);
});

test('코드 재확인은 GET만 사용하고 동명·다른 코드·검색 추가 페이지를 거절한다',async()=>{
 const browser=await chromium.launch({headless:true});try{const page=await browser.newPage();let response,writeRequests=0;
  await page.route('**/*',r=>{if(r.request().method()!=='GET')writeRequests++;return r.fulfill({contentType:r.request().url().includes('/dialog/')?'application/json':'text/html; charset=utf-8',body:r.request().url().includes('/dialog/')?JSON.stringify(response):'<input value="보존할 원문">'});});
  await page.goto('https://kimm.fairy.im/application/application-forms/81?page=3');await page.evaluate(()=>{sessionStorage.setItem('access_token',JSON.stringify('synthetic'));sessionStorage.setItem('workspace',JSON.stringify('synthetic'));});
  const binding={sectionId:80,search:{route:'certificate_name'}},proof={value:'합성 자격',code:'S80',proofKind:'live_exact_choice'};
  response={data:[{name:proof.value,code:proof.code}],last_page:1};assert.deepEqual(await recheckFairyStoredSelection(page,binding,proof),proof);
  for(const bad of [{data:[{name:proof.value,code:'OTHER'}],last_page:1},{data:[{name:proof.value,code:'S80'},{name:proof.value,code:'OTHER'}],last_page:1},{data:[{name:proof.value,code:'S80'}],last_page:2}]){response=bad;await assert.rejects(()=>recheckFairyStoredSelection(page,binding,proof),/SEARCH_RECHECK/);}
  assert.equal(writeRequests,0);assert.equal(await page.locator('input').inputValue(),'보존할 원문');
 }finally{await browser.close();}
});
test('재시작·다른 소유자·첨부가 섞인 복구는 브라우저 동작 전에 거절한다',async()=>{
 const device={ownerId:'1',deviceId:'d'},job={id:'j',state:'needs_review',ownerId:'1',deviceId:'d'};
 await assert.rejects(()=>resumeFairyInterruptedDraft({device,job,store:{read:async()=>({phase:'started'})}}),/ALREADY_STARTED/);
 await assert.rejects(()=>resumeFairyInterruptedDraft({device,job:{...job,ownerId:'2'}}),/INVALID/);
 await assert.rejects(()=>resumeFairyInterruptedDraft({device,job,store:{read:async k=>k==='input-job-j'?{ownerId:'1',jobId:'j',transferredUploads:[{}]}:null}}),/SCOPE_UNSUPPORTED/);
});
test('실제 Chromium에서 완료 칸 재입력 없이 미완료 전공·조건부 성적만 입력하고 저장 요청을 차단한다',async()=>{
 const f=fixture(),g=f.before.form.forms[0].subCtgs[0];g.sections.push({id:83,title:'학과/전공',code:'major',formType:'majors',value:''});
 const ref='fairy'+fairyHash('graduate_school_8.0.sections.2.value').slice(0,24),m={kind:'profile',materialRef:'profile:synthetic:major',text:'합성 연구전공',sha256:fairyHash('합성 연구전공')};
 f.source.materials.push(m);f.source.bindings.splice(1,0,{fieldRef:ref,materialRef:m.materialRef});
 const p=proposeFairyInterruptedDraft(f),browser=await chromium.launch({headless:true});let siteWrites=0;
 try{const page=await browser.newPage();await page.context().route('**/*',r=>{
   if(r.request().method()!=='GET')siteWrites++;
   return r.fulfill(r.request().url()===f.target.pageUrl?{contentType:'text/html; charset=utf-8',body:'<div id="form"><div><div>대학원</div><div><button type="button" id="add">추가하기</button></div></div></div><button id="save" type="button">임시저장</button>'}:{json:r.request().url().includes('/dialog/')?{data:[],last_page:1}:f.before.form});
  });await page.goto(f.target.pageUrl);await page.evaluate(({g,apiUrl})=>{
   sessionStorage.setItem('access_token',JSON.stringify('synthetic'));sessionStorage.setItem('workspace',JSON.stringify('synthetic'));
   window.inputNames=[];document.addEventListener('input',e=>window.inputNames.push(e.target.name));
   const box=document.getElementById('add').parentElement.parentElement;let values;
   document.getElementById('add').onclick=()=>{values=structuredClone(g);values.ctgCode='school';box.insertAdjacentHTML('beforeend',`
    <input name="graduate_school_8.0.sections.0.value">
    <input type="radio" name="graduate_school_8.0.sections.1.value" value="G45"><span>4.5점 만점</span>
    <input readonly name="graduate_school_8.0.sections.2.value"><input type="text" hidden name="graduate_school_8.0.sections.2.majors_code" value="">`);
    const radio=box.querySelector('[type=radio]');radio.onchange=()=>{values.sections[1].value=radio.value;box.insertAdjacentHTML('beforeend','<input type="number" step="any" name="graduate_school_8.0.sections.1.options.0.conditionalItems.0.value">');const n=box.lastElementChild;n.oninput=()=>values.sections[1].options[0].conditionalItems[0].value=n.value;};
    const major=box.querySelector('[readonly]');major.onclick=()=>{const d=document.createElement('div');d.setAttribute('role','dialog');d.innerHTML='<h2>전공 선택<button type="button">닫기</button></h2><input placeholder="검색어를 입력해주세요."><div id="result"></div>';document.body.append(d);d.querySelector('button').onclick=()=>d.remove();const q=d.querySelector('input');q.onkeydown=async e=>{if(e.key!=='Enter')return;await fetch('https://app.fairy.im/api/myPage/application/dialog/81/major?itemId=83&page=1&search='+encodeURIComponent(q.value));const b=document.createElement('button');b.textContent='['+q.value+']으로 직접 입력하기';b.onclick=()=>{major.value=q.value;values.sections[2].value=q.value;d.remove();};d.querySelector('#result').replaceChildren(b);};};
   };
   document.getElementById('save').onclick=()=>fetch(apiUrl,{method:'POST',body:JSON.stringify({graduate_school_8:[values],btnMode:'tempSave'})}).catch(()=>{});
  },{g,apiUrl:f.target.apiUrl});p.private.page=page;
  const writes=[];await finishFairyInterruptedDraft({plan:p,consumed:{materials:p.private.entries.map(e=>({key:'fairy-'+e.ref.slice(5),material:e.material}))},checkApproval:async()=>{},preserve:async r=>writes.push(r)});
  assert.equal(await page.locator('[name="graduate_school_8.0.sections.0.value"]').inputValue(),'');
  assert.equal(JSON.parse(p.private.body).graduate_school_8[0].sections[0].value,'합성 대학원');
  assert.equal(siteWrites,0);assert.equal(writes.at(-1).newInputs,3);assert.equal(writes.at(-1).restoredOriginals,1);
  assert.equal((await page.evaluate(()=>window.inputNames)).includes('graduate_school_8.0.sections.0.value'),false);
 }finally{await browser.close();}
});
