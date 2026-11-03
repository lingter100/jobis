import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {captureFairyFields,applyFairyField,readFairyField} from '../src/fairy-fields.mjs';
import {buildFairyDraftPlan} from '../src/fairy-draft-state.mjs';
import {fairyTarget,fairyHash} from '../src/fairy-form.mjs';
const group={id:9,formId:'career_9',title:'직장경력',code:'career',desc:'',limitAppendCount:3,sections:[{id:12,title:'근무기관명',code:'organization_name',formType:'organizations',isRequired:true,value:''}]};
const form={isSubmitted:false,pages:[{page_idx:2}],forms:[{code:'career',subCtgs:[group]}],values:{}};
const url='https://kimm.fairy.im/application/application-forms/7?page=2';
const name='career_9.0.sections.0.value';
const html=`<meta charset="utf-8"><input name="${name}" readonly onclick="openSearch()"><input name="career_9.0.sections.0.organizations_code" hidden type="text"><script>
function openSearch(){const d=document.createElement('div');d.role='dialog';d.innerHTML='<h2>기관 선택<button><span aria-hidden="true">clear</span></button></h2><input placeholder="검색어를 입력해주세요."><div id="results"></div>';document.body.append(d);d.querySelector('input').onkeydown=async e=>{if(e.key!=='Enter')return;const text=e.target.value;const data=await fetch('https://app.fairy.im/api/myPage/application/dialog/7/organization_name?page=1&itemId=12&search='+encodeURIComponent(text)).then(r=>r.json());const pick=document.createElement('button');pick.textContent='['+text+']으로 직접 입력하기';pick.onclick=()=>{document.getElementsByName('${name}')[0].value=text;d.remove();};document.getElementById('results').replaceChildren(pick);};}
</script>`;
async function setup(data={data:[],last_page:1}){
 const browser=await chromium.launch({headless:true});const page=await browser.newPage();await page.addInitScript(()=>{sessionStorage.setItem('access_token',JSON.stringify('synthetic-only'));sessionStorage.setItem('workspace',JSON.stringify('synthetic-only'));});
 await page.route('**/*',r=>r.fulfill(r.request().url()===url?{contentType:'text/html',body:html}:{contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(r.request().url().includes('/forms')?form:data)}));await page.goto(url);return {browser,page};
}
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
test('기관 검색이 여러 결과·미확인 코드·추가 페이지를 반환하면 임의 선택하지 않는다',async()=>{
 for(const data of [{data:[{id:1,name:'동명이름'}],last_page:1},{data:[],last_page:2}]){
  const {browser,page}=await setup(data);try{const c=await captureFairyFields(page),t=[...c.targets.values()][0];await assert.rejects(()=>applyFairyField(page,t,'동명이름',async()=>{}),/REQUIRES_REVIEW/);assert.equal(await t.handle.inputValue(),'');}finally{await browser.close();}
 }
});
