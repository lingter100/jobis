import{test}from'node:test';import assert from'node:assert/strict';import{chromium}from'playwright';
import{captureInputPage,applyApprovedField}from'../src/approved-input-page.mjs';import{fairyHash}from'../src/fairy-form.mjs';
test('검색이 자동 채운 일반 칸은 승인 원문과 같을 때만 재입력 없이 확인한다',async()=>{
 const browser=await chromium.launch({headless:true});try{for(const match of [true,false]){
  const page=await browser.newPage(),url='https://kimm.fairy.im/application/application-forms/7?page=3';
  const form={isSubmitted:false,pages:[{page_idx:3}],values:{},forms:[{code:'etc',subCtgs:[{formId:'certificate_9',title:'자격증',code:'certificate',limitAppendCount:10,sections:[{id:1,title:'발급기관',formType:'textField',value:'',isRequired:true}]}]}]};
  await page.route('**/*',r=>r.fulfill({contentType:r.request().url().includes('/api/')?'application/json':'text/html; charset=utf-8',body:r.request().url().includes('/api/')?JSON.stringify(form):'<input name="certificate_9.0.sections.0.value">'}));await page.goto(url);
  await page.evaluate(()=>{sessionStorage.setItem('access_token',JSON.stringify('synthetic'));sessionStorage.setItem('workspace',JSON.stringify('synthetic'));window.inputCount=0;document.querySelector('input').addEventListener('input',()=>window.inputCount++);});
  const context={id:'11111111-1111-4111-8111-111111111111',siteSessionId:'22222222-2222-4222-8222-222222222222',postingId:'synthetic',positionId:'position',ownerId:'1',deviceId:'33333333-3333-4333-8333-333333333333'};
  context.allowedOrigin='https://kimm.fairy.im';const snapshot=await captureInputPage(page,context),field=snapshot.input.fields[0],text='승인한 발급기관';await page.locator('input').evaluate((e,value)=>e.value=value,match?text:'다른 기관');
  const args={page,snapshot,client:{resolve:async()=>({approvalId:'approval',fieldRef:field.ref,observationHash:'hash',material:{kind:'profile',materialRef:'profile:issuer',text,sha256:fairyHash(text)}})},device:{},approvalId:'approval',observationHash:'hash',action:{action:'fill',fieldRef:field.ref,materialRef:'profile:issuer'},assertOwner:async()=>{}};
  if(match){const result=await applyApprovedField(args);assert.equal(result.inputVerified,true);assert.equal(result.persisted,false);}else await assert.rejects(()=>applyApprovedField(args),/PC_INPUT_VALUE_CHANGED/);
  assert.equal(await page.evaluate(()=>window.inputCount),0);assert.equal(await page.locator('input').inputValue(),match?text:'다른 기관');await snapshot.close();await page.close();
 }}finally{await browser.close();}
});
