import test from 'node:test';import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';import{chromium}from'playwright';
import{captureInputPage,applyApprovedField}from'../src/approved-input-page.mjs';
import{buildFairyDraftPlan,fairyDraftManifest}from'../src/fairy-draft-state.mjs';
import{fairyHash,fairyTarget}from'../src/fairy-form.mjs';

test('Fairy 라디오는 실제 선택지로 관찰·승인하고 기존 선택 충돌과 fill 우회를 막는다',async()=>{
 const browser=await chromium.launch({headless:true});try{
  const target=fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=1'),name='university_9.0.sections.0.value';
  const group={id:9,formId:'university_9',title:'대학교',code:'university',desc:'',ctgCode:'school',limitAppendCount:3,sections:[{id:12,title:'졸업구분',formType:'radioGroup',value:'',isRequired:true,options:[{label:'졸업',value:'graduate'},{label:'재학',value:'enrolled'}]}]};
  const form={isSubmitted:false,pages:[{page_idx:1}],forms:[{code:'school',subCtgs:[group]}],values:{}};
  const page=await browser.newPage();await page.route('**/*',r=>r.fulfill(r.request().url()===target.pageUrl?{contentType:'text/html; charset=utf-8',body:`<input type="radio" name="${name}" value="graduate"><input type="radio" name="${name}" value="enrolled">`}:{contentType:'application/json',body:JSON.stringify(form)}));
  await page.goto(target.pageUrl);await page.evaluate(()=>{sessionStorage.setItem('access_token',JSON.stringify('synthetic'));sessionStorage.setItem('workspace',JSON.stringify('synthetic'));});
  const context={allowedOrigin:'https://kimm.fairy.im',expectedOwnerId:'1',postingId:'p',positionId:'j',siteSessionId:randomUUID()},snapshot=await captureInputPage(page,context),field=snapshot.input.fields[0];
  assert.equal(field.kind,'RADIO');assert.equal(field.controlType,null);assert.deepEqual(field.options.map(o=>o.label),['졸업','재학']);
  const params=(s,text,action='check')=>{const material={kind:'profile',materialRef:'profile:synthetic:graduationStatus',text,sha256:fairyHash(text)};return{page,snapshot:s,device:{},approvalId:'a',observationHash:'h',action:{action,fieldRef:field.ref,materialRef:material.materialRef},assertOwner:async()=>{},client:{resolve:async()=>({approvalId:'a',observationHash:'h',fieldRef:field.ref,material})}};};
  const receipt=await applyApprovedField(params(snapshot,'졸업'));assert.equal(receipt.inputVerified,true);assert.equal(await page.locator('input:checked').getAttribute('value'),'graduate');
  const values={university_9:[structuredClone(group)]};values.university_9[0].sections[0].value='graduate';
  const before={form,principalSha256:'a'.repeat(64)},plan=buildFairyDraftPlan({target,before,body:Buffer.from(JSON.stringify({btnMode:'tempSave',...values})),snapshot,receipts:[receipt]});
  assert.equal(plan.questions.length,1);assert.deepEqual(fairyDraftManifest({...before,form:{...form,values}},target,plan.private.fields,plan.private.added),plan.after);
  const next=await captureInputPage(page,context);await assert.rejects(()=>applyApprovedField(params(next,'재학')),/EXISTING_VALUE/);
  const fresh=await captureInputPage(page,context);await assert.rejects(()=>applyApprovedField(params(fresh,'졸업','fill')),/KIND_MISMATCH/);
  await snapshot.close();await next.close();await fresh.close();
 }finally{await browser.close();}
});
