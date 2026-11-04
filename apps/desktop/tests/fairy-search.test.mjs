import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {captureFairyFields,applyFairyField,readFairyField} from '../src/fairy-fields.mjs';
import {buildFairyDraftPlan,fairyDraftManifest} from '../src/fairy-draft-state.mjs';
import {fairyReadbackFields} from '../src/fairy-readback.mjs';
import {canonicalDraftManifest} from '../src/draft-save-runner.mjs';
import {fairyTarget,fairyHash} from '../src/fairy-form.mjs';
import {recheckFairySearch} from '../src/fairy-search-recovery.mjs';
const group={id:9,formId:'career_9',title:'직장경력',code:'career',desc:'',limitAppendCount:3,sections:[{id:12,title:'근무기관명',code:'organization_name',formType:'organizations',isRequired:true,value:''}]};
const form={isSubmitted:false,pages:[{page_idx:2}],forms:[{code:'career',subCtgs:[group]}],values:{}};
const url='https://kimm.fairy.im/application/application-forms/7?page=2';
const name='career_9.0.sections.0.value';
const html=`<meta charset="utf-8"><input name="${name}" readonly onclick="openSearch()"><input name="career_9.0.sections.0.organizations_code" hidden type="text"><script>
function openSearch(){const d=document.createElement('div');d.role='dialog';d.innerHTML='<h2>기관 선택<button><span aria-hidden="true">clear</span></button></h2><input placeholder="검색어를 입력해주세요."><div id="results"></div>';document.body.append(d);d.querySelector('input').onkeydown=async e=>{if(e.key!=='Enter')return;const text=e.target.value;const data=await fetch('https://app.fairy.im/api/myPage/application/dialog/7/organization_name?page=1&itemId=12&search='+encodeURIComponent(text)).then(r=>r.json());const pick=document.createElement('button');pick.textContent='['+text+']으로 직접 입력하기';pick.onclick=()=>{document.getElementsByName('${name}')[0].value=text;d.remove();};document.getElementById('results').replaceChildren(pick);};}
</script>`;
async function setup(data={data:[],last_page:1},major=false){
 const source=structuredClone(form);let markup=html;
 if(data.data?.some(r=>r.code!==undefined))markup=markup.replace("pick.textContent='['+text+']으로 직접 입력하기';","const exact=data.data.filter(r=>r.name===text);pick.textContent='['+text+']';").replace("d.remove();};document", "document.getElementsByName('career_9.0.sections.0.organizations_code')[0].value=String(exact[0]?.code??'');d.remove();};document");
 if(major){const g=source.forms[0].subCtgs[0];source.forms[0].code='school';g.sections[0]={...g.sections[0],title:'전공명',code:'major',formType:'majors'};markup=markup.replaceAll('organization_name','major').replaceAll('organizations_code','majors_code').replaceAll('기관 선택','전공 선택');}
 const browser=await chromium.launch({headless:true});const page=await browser.newPage();await page.addInitScript(()=>{sessionStorage.setItem('access_token',JSON.stringify('synthetic-only'));sessionStorage.setItem('workspace',JSON.stringify('synthetic-only'));});
 await page.route('**/*',r=>r.fulfill(r.request().url()===url?{contentType:'text/html',body:markup}:{contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(r.request().url().includes('/forms')?source:data)}));await page.goto(url);
 await page.evaluate(()=>document.addEventListener('click',e=>{if(e.target.closest('h2 button'))e.target.closest('[role=dialog]').remove();}));return {browser,page};
}
test('사라진 검색 증거는 현재 선택지만 읽어 재확인하며 지원서 값·숨김 코드를 쓰지 않는다',async()=>{
 const {browser,page}=await setup();try{
  const c=await captureFairyFields(page),t=[...c.targets.values()][0],text='재확인 목업 기관';
  const restored={...t,state:{value:text}},receipt={fieldRef:t.field.ref,sha256:fairyHash(text),inputVerified:true,persisted:false,submissionAuthorized:false};
  const values={career_9:[{sections:[{value:text,organizations_code:''}]}]};
  const proof=await recheckFairySearch(page,restored,receipt,values);
  assert.equal(proof.proofKind,'live_direct_choice_recheck');assert.equal(proof.inputRepeated,false);
  assert.equal(await t.handle.inputValue(),'');assert.equal(await page.getByRole('dialog').count(),0);
  values.career_9[0].sections[0].organizations_code='unverified';
  await assert.rejects(()=>recheckFairySearch(page,restored,receipt,values),/RECHECK/);
  values.career_9[0].sections[0].organizations_code='';
  await assert.rejects(()=>recheckFairySearch(page,restored,{...receipt,sha256:'b'.repeat(64)},values),/RECHECK/);
 }finally{await browser.close();}
});
test('기관 검색 결과가 비었을 때만 정확한 직접 입력 항목을 선택하고 저장 계획을 만든다',async()=>{
 const {browser,page}=await setup();let snapshot;try{
  const captured=await captureFairyFields(page);snapshot=captured;const target=[...captured.targets.values()][0];assert.equal(target.fairyField.search.codeKey,'organizations_code');
  let checks=0;await applyFairyField(page,target,'[목업] 가상기관',async()=>checks++);assert.ok(checks>=2);assert.equal((await readFairyField(target)).value,'[목업] 가상기관');
  target.state=await readFairyField(target);const values={career_9:[{...structuredClone(group),ctgCode:'career'}]};values.career_9[0].sections[0].value=target.state.value;values.career_9[0].sections[0].organizations_code='';
  const receipts=[{fieldRef:target.field.ref,sha256:fairyHash(target.state.value),inputVerified:true,persisted:false,submissionAuthorized:false}];
  const make=()=>buildFairyDraftPlan({target:fairyTarget(url),before:{form,principalSha256:'a'.repeat(64)},snapshot:captured,receipts,body:Buffer.from(JSON.stringify({...values,btnMode:'tempSave'}))});
  assert.equal(make().questions.length,1);values.career_9[0].sections[0].organizations_code='different';assert.throws(make,/SEARCH_SELECTION/);
 }finally{await browser.close();}
});

test('전공 검색도 빈 결과의 직접 입력만 처리하며 동명 전공 코드는 임의 선택하지 않는다',async()=>{
 for(const data of [{data:[],last_page:1},{data:[{name:'컴퓨터공학과',code:'U-1'},{name:'컴퓨터공학과',code:'G-2'}],last_page:1}]){
  const {browser,page}=await setup(data,true);try{const c=await captureFairyFields(page),t=[...c.targets.values()][0];assert.equal(t.fairyField.search.codeKey,'majors_code');
   if(data.data.length)await assert.rejects(()=>applyFairyField(page,t,'컴퓨터공학과',async()=>{}),/REQUIRES_REVIEW/);
   else {await applyFairyField(page,t,'가상 검증 전공',async()=>{});assert.equal(t.fairySelection.code,'');assert.equal((await readFairyField(t)).value,'가상 검증 전공');}
  }finally{await browser.close();}
 }
});
test('기관 검색이 여러 결과·미확인 코드·추가 페이지를 반환하면 임의 선택하지 않는다',async()=>{
 for(const data of [{data:[{id:1,name:'동명이름'}],last_page:1},{data:[],last_page:2}]){
  const {browser,page}=await setup(data);try{const c=await captureFairyFields(page),t=[...c.targets.values()][0];await assert.rejects(()=>applyFairyField(page,t,'동명이름',async()=>{}),/REQUIRES_REVIEW/);assert.equal(await t.handle.inputValue(),'');}finally{await browser.close();}
 }
});

test('검색 응답 오류를 원문 없는 단계 코드로 남기고 입력하지 않는다',async()=>{
 const {browser,page}=await setup();try{
  await page.route('**/dialog/**',r=>r.fulfill({status:503,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"data":[],"last_page":1}'}));
  const capture=await captureFairyFields(page),target=[...capture.targets.values()][0];
  await assert.rejects(()=>applyFairyField(page,target,'비공개 목업 기관',async()=>{}),error=>{
   assert.equal(error.message,'PC_INPUT_FAIRY_SEARCH_RESPONSE_INVALID');
   assert.equal(error.message.includes('비공개'),false);return true;
  });
  assert.equal(await target.handle.inputValue(),'');assert.equal(target.fairySelection,undefined);
 }finally{await browser.close();}
});

test('정확한 단일 검색 결과의 이름과 코드를 승인에 묶고 코드만 바뀐 저장본도 검출한다',async()=>{
 const text='합성 기관',code='TEST_17',{browser,page}=await setup({data:[{name:text,code}],last_page:1});
 try{
  const c=await captureFairyFields(page),t=[...c.targets.values()][0];await applyFairyField(page,t,text,async()=>{});t.state=await readFairyField(t);
  assert.deepEqual(t.fairySelection,{value:text,code,proofKind:'live_exact_choice'});
  const values={career_9:[{...structuredClone(group),ctgCode:'career'}]};Object.assign(values.career_9[0].sections[0],{value:text,organizations_code:code});
  const make=()=>buildFairyDraftPlan({target:fairyTarget(url),before:{form,principalSha256:'a'.repeat(64)},snapshot:c,
   receipts:[{fieldRef:t.field.ref,sha256:fairyHash(text),inputVerified:true,persisted:false,submissionAuthorized:false}],body:Buffer.from(JSON.stringify({...values,btnMode:'tempSave'}))});
  const plan=make();assert.equal(plan.before.formSha256,plan.after.formSha256);
  assert.equal(plan.before.fields[0].siteSelectionSha256,fairyHash(''));assert.equal(plan.after.fields[0].siteSelectionSha256,fairyHash(code));
  assert.deepEqual(canonicalDraftManifest(plan.after),plan.after);
  const state={form:{...form,values},principalSha256:'a'.repeat(64)},preparation={adapterId:plan.adapterId,sectorId:plan.sectorId,questions:plan.questions};
  const read=()=>fairyDraftManifest(state,fairyTarget(url),fairyReadbackFields(state,fairyTarget(url),preparation,{after:plan.after}));
  assert.deepEqual(read(),plan.after);values.career_9[0].sections[0].organizations_code='WRONG';assert.notDeepEqual(read(),plan.after);assert.throws(make,/SEARCH_SELECTION/);
  values.career_9[0].sections[0].organizations_code=code;t.fairySelection.proofKind='invented';assert.throws(make,/SEARCH_SELECTION/);
 }finally{await browser.close();}
});

test('동명 결과·미완료 페이지·허용하지 않은 코드는 선택하지 않는다',async()=>{
 for(const data of [{data:[{name:'합성 기관',code:'A'},{name:'합성 기관',code:'B'}],last_page:1},{data:[{name:'합성 기관',code:'A'}],last_page:2},{data:[{name:'합성 기관',code:'../../x'}],last_page:1}]){
  const {browser,page}=await setup(data);try{const c=await captureFairyFields(page),t=[...c.targets.values()][0];await assert.rejects(()=>applyFairyField(page,t,'합성 기관',async()=>{}));assert.equal(await t.handle.inputValue(),'');}finally{await browser.close();}
 }
});
