import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fairyTarget,fairyBinding,fairyHash} from '../src/fairy-form.mjs';
import {captureFairyFields,applyFairyField,validateFairyText} from '../src/fairy-fields.mjs';
import {buildFairyDraftPlan,fairyDraftManifest,restoreFairyDraftPlan} from '../src/fairy-draft-state.mjs';
import {resumeFairyDraftPreparation} from '../src/fairy-draft-recovery.mjs';
import {describeNextControl,isNextControl} from '../src/input-next-step.mjs';
import {repeatRowScope} from '../src/input-repeat-row.mjs';

const section=(id,title,formType,value='',extra={})=>({id,title,formType,value,isRequired:true,...extra});
export function fixture(){
 const group={id:9,formId:'training_institute_9',code:'training_institute',title:'교육이수',desc:'합성',ctgCode:'etc',limitAppendCount:10,
  sections:[section(1,'과정명','textField','',{rules:{maxLength:{value:30}}}),section(2,'기간','dateRange',{start_date:'',end_date:''},{rules:{min:{value:'1900-01-01'},max:{value:'2099-12-31'}}}),
   section(3,'시간','textField','',{attrs:{textFieldProps:{type:'number'}},rules:{min:{value:'0'},max:{value:'100'}}})]};
 const form={isSubmitted:false,pages:[{page_idx:3}],forms:[{code:'etc',subCtgs:[group]}],values:{}};
 return {group,form,target:fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=3')};
}
const row=g=>Object.fromEntries(['id','title','code','desc','formId','ctgCode','sections'].map(k=>[k,structuredClone(g[k])]));

test('학력 반복 추가는 대학교·대학원 영역을 구분하고 제출 문구를 거절한다',()=>{
 const meta={type:'button',disabled:false,formAction:null,formMethod:null};
 assert.equal(repeatRowScope({...meta,label:'학력 대학교 추가'}),'학력 대학교');
 assert.equal(repeatRowScope({...meta,label:'학력 대학원 추가'}),'학력 대학원');
 assert.equal(repeatRowScope({...meta,label:'학력 제출 추가'}),null);
});
test('대학교·대학원 추가만 표시하고 계약이 없는 학위논문 추가는 제외한다',async()=>{
 const browser=await chromium.launch({headless:true});try{
  const f=fixture(),titles=['대학교','대학원','학위논문'];f.form.forms=[{code:'school',subCtgs:titles.map((title,i)=>({...f.group,title,formId:`academic_${i+1}`}))}];
  const page=await browser.newPage();await page.route('**/*',r=>r.fulfill({contentType:r.request().url().includes('/api/')?'application/json':'text/html; charset=utf-8',body:r.request().url().includes('/api/')?JSON.stringify(f.form):titles.map(t=>`<div><div>${t}</div><div><button type="button">추가하기</button></div></div>`).join('')}));
  await page.goto(f.target.pageUrl);await page.evaluate(()=>{sessionStorage.setItem('access_token',JSON.stringify('synthetic'));sessionStorage.setItem('workspace',JSON.stringify('synthetic'));});
  const captured=await captureFairyFields(page);assert.deepEqual(captured.controls.map(c=>c.label),['학력 대학교 추가','학력 대학원 추가']);
 }finally{await browser.close();}
});
test('회사·단계·실제 항목과 한계가 맞지 않는 이름 및 값은 거절한다',()=>{
 const f=fixture();for(const url of ['https://other.fairy.im/application/application-forms/7?page=3',f.target.pageUrl+'&page=3',f.target.pageUrl+'#x'])assert.throws(()=>fairyTarget(url));
 assert.equal(fairyBinding(f.form,'training_institute_99.0.sections.0.value'),null);
 const date=fairyBinding(f.form,'training_institute_9.0.sections.1.value.start_date');
 validateFairyText(date,'2024-02-29');assert.throws(()=>validateFairyText(date,'2025-02-29'),/DATE/);
 assert.throws(()=>validateFairyText(fairyBinding(f.form,'training_institute_9.0.sections.2.value'),'101'),/NUMBER/);
});
test('미전송 본문 해시·소유자·기기가 다른 복구는 사이트 쓰기 전에 거절한다',async()=>{
 const f=fixture(),page={url:()=>f.target.pageUrl};
 await assert.rejects(()=>restoreFairyDraftPlan(page,{schema:'fairy-unsaved-preparation.v1',writeAttempted:false,submissionAuthorized:false,target:f.target,bodyBase64:Buffer.from('{}').toString('base64'),bodySha256:'a'.repeat(64)}),/RECOVERY_INVALID/);
 await assert.rejects(()=>resumeFairyDraftPreparation({store:{read:async()=>({ownerId:'2',deviceId:'d',inputJobId:'j'})},device:{ownerId:'1',deviceId:'d'},job:{id:'j'},session:{page}}),/RECOVERY_INVALID/);
});
test('반복 행의 승인한 값만 바뀌고 기존 값·첨부·정의·행 순서는 보존한다',()=>{
 const f=fixture(),before={form:f.form,principalSha256:'a'.repeat(64)},values={training_institute_9:[row(f.group),row(f.group)]},targets=new Map(),receipts=[];
 for(let i=0;i<2;i++)for(const [suffix,value] of [['0.value',`합성 과정 ${i}`],['1.value.start_date','2024-03-01'],['1.value.end_date','2024-03-02'],['2.value','16']]){
  const name=`training_institute_9.${i}.sections.${suffix}`,binding=fairyBinding(f.form,name),path=name.split('.');let p=values;for(const k of path.slice(0,-1))p=p[k];p[path.at(-1)]=value;
  targets.set(name,{fairyField:binding,field:{kind:'TEXT',label:binding.label},state:{value}});receipts.push({fieldRef:name,sha256:fairyHash(value),inputVerified:true,persisted:false,submissionAuthorized:false});
 }
 const build=()=>buildFairyDraftPlan({target:f.target,before,snapshot:{targets},receipts,body:Buffer.from(JSON.stringify({btnMode:'tempSave',...values}))});
 const plan=build();assert.equal(plan.before.formSha256,plan.after.formSha256);assert.equal(plan.questions.length,8);
 assert.deepEqual(fairyDraftManifest({...before,form:{...f.form,values}},f.target,plan.private.fields,plan.private.added),plan.after);
 values.training_institute_9[0].title='다른 영역';assert.throws(build,/UNAPPROVED/);values.training_institute_9[0].title=f.group.title;
 values.training_institute_9.reverse();assert.throws(build,/INPUT_NOT_READY/);values.training_institute_9.reverse();
 values.training_institute_9.push(row(f.group));assert.throws(build,/UNAPPROVED/);values.training_institute_9.pop();
 values.training_institute_9[0].limitAppendCount=f.group.limitAppendCount;assert.deepEqual(build().after,plan.after);
 values.training_institute_9[0].limitAppendCount=99;assert.throws(build,/METADATA/);delete values.training_institute_9[0].limitAppendCount;
 const bad=Buffer.from(JSON.stringify({btnMode:'submit',...values}));assert.throws(()=>buildFairyDraftPlan({target:f.target,before,snapshot:{targets},receipts,body:bad}),/FINAL_SUBMISSION/);
});
test('실제 Chromium에서 동적 이름 기반 날짜·숫자·반복 추가 인식과 저장 없는 다음 이동 차단',async()=>{
 const browser=await chromium.launch({headless:true});try{
  const f=fixture(),context=await browser.newContext();await context.route('**/*',route=>route.fulfill({contentType:route.request().url().includes('/api/')?'application/json':'text/html; charset=utf-8',body:route.request().url().includes('/api/')?JSON.stringify(f.form):`<div><div>교육이수</div><input name="training_institute_9.0.sections.1.value.start_date" type="date"><input name="training_institute_9.0.sections.2.value" type="number" min="0" max="100"><div><button type="button">추가하기</button></div></div><button type="button" id="next">다음</button>`}));
  const page=await context.newPage();await page.goto(f.target.pageUrl);await page.evaluate(()=>{sessionStorage.setItem('access_token',JSON.stringify('synthetic'));sessionStorage.setItem('workspace',JSON.stringify('synthetic'));});
  const c=await captureFairyFields(page);assert.equal(c.fields.length,2);assert.equal(c.controls.length,1);
  const date=[...c.targets.values()].find(t=>t.fairyField.mode==='date'),number=[...c.targets.values()].find(t=>t.fairyField.mode==='number');
  await applyFairyField(page,date,'2024-02-29',async()=>{});await applyFairyField(page,number,'16',async()=>{});
  assert.equal(await date.handle.inputValue(),'2024-02-29');assert.equal(await number.handle.inputValue(),'16');
  await assert.rejects(()=>applyFairyField(page,number,'101',async()=>{}),/NUMBER/);
  const meta=await page.locator('#next').evaluate(describeNextControl);assert.equal(meta.requiresDraftSave,true);assert.equal(isNextControl(meta),false);
 }finally{await browser.close();}
});
