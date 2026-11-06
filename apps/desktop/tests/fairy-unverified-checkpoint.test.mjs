import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fairyHash,fairyTarget} from '../src/fairy-form.mjs';
import {proposeFairyInterruptedDraft,finishFairyInterruptedDraft,resumeFairyInterruptedDraft} from '../src/fairy-interrupted-draft.mjs';

test('차단된 미검증 본문·영수증을 보호 체크포인트에 남기고 저장·자동 재개하지 않는다', {timeout:20000},async()=>{
 const group={id:8,title:'대학원',code:'graduate_school',formId:'graduate_school_8',desc:'합성',limitAppendCount:4,sections:[
  {id:80,title:'학교명',code:'school',formType:'textField',value:''},
  {id:81,title:'증빙',code:'file',formType:'file',value:''}]};
 const target=fairyTarget('https://kimm.fairy.im/application/application-forms/81?page=1');
 const ref='fairy'+fairyHash('graduate_school_8.0.sections.0.value').slice(0,24);
 const material={kind:'profile',materialRef:'profile:synthetic:school',text:'합성 대학원',sha256:fairyHash('합성 대학원')};
 const receipt={fieldRef:ref,materialRef:material.materialRef,sha256:material.sha256,inputVerified:true,persisted:false,submissionAuthorized:false};
 const before={principalSha256:'a'.repeat(64),form:{forms:[{code:'school',subCtgs:[group]}],pages:[{page_idx:1}],values:{},isSubmitted:false}};
 const source={sourceHash:'c'.repeat(64),inputJobState:'needs_review',submissionAuthorized:false,materials:[material],bindings:[{fieldRef:ref,materialRef:material.materialRef}]};
 const plan=proposeFairyInterruptedDraft({target,before,source,receipts:[receipt]}),priorBody=Buffer.from(plan.private.body);
 const browser=await chromium.launch({headless:true});let writes=0;
 try{
  const page=await browser.newPage();page.setDefaultTimeout(5000);
  await page.context().route('**/*',route=>{
   if(route.request().method()!=='GET')writes++;
   return route.fulfill(route.request().url()===target.pageUrl?{contentType:'text/html; charset=utf-8',body:
    '<div><div>대학원</div><div><button type="button" id="add">추가하기</button></div></div><button type="button" id="save">임시저장</button>'}:{json:before.form});
  });
  await page.goto(target.pageUrl);
  await page.evaluate(({group,url})=>{
   sessionStorage.setItem('access_token',JSON.stringify('synthetic'));sessionStorage.setItem('workspace',JSON.stringify('synthetic'));
   window.inputs=0;document.addEventListener('input',()=>window.inputs++);
   let row;document.getElementById('add').onclick=()=>{row=structuredClone(group);row.ctgCode='school';};
   document.getElementById('save').onclick=()=>fetch(url,{method:'POST',body:JSON.stringify({graduate_school_8:[row],btnMode:'tempSave',
    fileCount:{graduate_school_8:[{sections:[null,{value:1}]}]}})}).catch(()=>{});
  },{group,url:target.apiUrl});
  plan.private.page=page;const records=[];
  await assert.rejects(()=>finishFairyInterruptedDraft({plan,consumed:{materials:[{key:'fairy-'+ref.slice(5),material}]},checkApproval:async()=>{},
   preserve:async value=>records.push(structuredClone(value))}),/PC_DRAFT_FILE_COUNT_CHANGED/);
  assert.equal(records.length,1);const saved=records[0],captured=saved.unverifiedRequest,body=Buffer.from(captured.bodyBase64,'base64');
  assert.equal(saved.phase,'captured_unverified');assert.equal(saved.bodyBase64,undefined);assert.equal(saved.newInputs,0);
  assert.equal(captured.bodySha256,fairyHash(body));assert.deepEqual(captured.receipts,[receipt]);
  for(const key of ['validated','writeAuthorized','writeAttempted','submissionAuthorized'])assert.equal(captured[key],false);
  assert.equal(JSON.parse(body).graduate_school_8[0].sections[0].value,'');assert.deepEqual(plan.private.body,priorBody);
  assert.equal(writes,0);assert.equal(await page.evaluate(()=>window.inputs),0);
  let additionalAccess=0;
  await assert.rejects(()=>resumeFairyInterruptedDraft({device:{ownerId:'1',deviceId:'d'},job:{id:'j',state:'needs_review',ownerId:'1',deviceId:'d'},
   store:{read:async()=>saved},client:new Proxy({}, {get(){additionalAccess++;throw Error('unexpected');}})}),/PC_DRAFT_RECOVERY_ALREADY_STARTED/);
  assert.equal(additionalAccess,0);assert.equal(writes,0);
 }finally{await browser.close();}
});
