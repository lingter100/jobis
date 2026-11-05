import test from 'node:test';import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';import{chromium}from'playwright';
import{captureInputPage,applyApprovedField}from'../src/approved-input-page.mjs';
import{buildFairyDraftPlan,fairyDraftManifest}from'../src/fairy-draft-state.mjs';
import{fairyHash,fairyTarget}from'../src/fairy-form.mjs';
import {createGenericFairyProtocol,readGenericFairyExpectations} from '../src/generic-fairy-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {genericReadbackExpectation} from '../src/generic-action-readback.mjs';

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

test('공통 Fairy 라디오는 옵션과 문항을 분리하고 실제 선택·원본 보존·새 연결 상태를 대조한다',{timeout:15000},async()=>{
 const browser=await chromium.launch({headless:true});try{
  const target=fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=1');
  const group={id:9,formId:'university_9',title:'대학교',code:'university',desc:'',limitAppendCount:3,
   sections:[{id:12,title:'졸업구분',formType:'radioGroup',value:'',isRequired:true,options:[{label:'졸업',value:'graduate'},{label:'재학',value:'enrolled'}]}]};
  const old={...structuredClone(group),ctgCode:'school'};old.sections[0].value='enrolled';
  const form={isSubmitted:false,pages:[{page_idx:1}],forms:[{code:'school',subCtgs:[group]}],values:{university_9:[old]}};
  const name='university_9.1.sections.0.value',page=await browser.newPage();let current=form,writes=0;
  await page.route('**/*',r=>{if(r.request().method()!=='GET'){writes++;return r.abort();}
   return r.fulfill({contentType:'text/html',body:`<meta charset="utf-8"><form>
    <label>졸업<input type="radio" name="university_9.0.sections.0.value" value="graduate"></label><label>재학<input type="radio" name="university_9.0.sections.0.value" value="enrolled" checked></label>
    <label>졸업<input type="radio" name="${name}" value="graduate"></label><label>재학<input type="radio" name="${name}" value="enrolled"></label></form><script>window.changes=0;document.addEventListener('change',()=>window.changes++);</script>`});});
  await page.goto(target.pageUrl);
  const journal={protocol:{adapter:'fairy-step.v1',target,before:{form,principalSha256:'a'.repeat(64)},fields:{},uploads:{}}};
  const protocol=await createGenericFairyProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{}});
  const context={allowedOrigin:'https://kimm.fairy.im',ownerId:'owner',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol};
  const snapshot=await captureGenericActionPage(page,context),t=[...snapshot.targets.values()].find(t=>t.meta.name==='졸업');
  assert.deepEqual(snapshot.observation.elements.map(e=>e.name),['졸업','재학']);assert.match(t.meta.context,/2행 졸업구분/);
  const policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,assertCurrent:async()=>{},assertPublicUrl:async()=>{},
   authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]})});
  const material={approved:true,ownerId:'owner',jobId:'job',revision:'1',kind:'profile',materialRef:'status',text:'졸업',sha256:genericHash('졸업')};
  const run=(snap,target,source)=>executeGenericAction({page,snapshot:snap,action:{action:'check',element_ref:target.element.ref},checkAction:p=>policy.checkAction(p),
   resolveMaterial:async()=>source,journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  const receipt=await run(snapshot,t,material);assert.equal(receipt.verified,true);assert.equal(await page.evaluate(()=>window.changes),1);
  await protocol.record(snapshot,receipt,material);const expected=await genericReadbackExpectation(snapshot,receipt,material);
  assert.deepEqual(expected.protocol.radioOption,{label:'졸업',value:'graduate'});
  const next=await captureGenericActionPage(page,context),other=[...next.targets.values()].find(t=>t.meta.name==='재학');
  await assert.rejects(run(next,other,{...material,text:'재학',sha256:genericHash('재학')}),/EXISTING_VALUE/);assert.equal(await page.evaluate(()=>window.changes),1);
  const added={...structuredClone(group),ctgCode:'school'};added.sections[0].value='graduate';const values={university_9:[structuredClone(old),added]};
  const make=v=>protocol.verifyRequest({request:{url:()=>target.apiUrl,method:()=> 'POST',postDataBuffer:()=>Buffer.from(JSON.stringify({btnMode:'tempSave',...v})),
   headers:()=>({'content-type':'application/json'}),frame:()=>page.mainFrame(),isNavigationRequest:()=>false,redirectedFrom:()=>null},
   plan:{operationId:'save',operation:'click',pageUrl:target.pageUrl,action:{action:'click',element_ref:'save'}},evidence:{fairy:true,fairyDraft:true}});
  const proof=await make(values);assert.equal(proof.proof.protocol.beforeFormSha256,proof.proof.protocol.afterFormSha256);
  const changed=structuredClone(values);changed.university_9[0].sections[0].value='graduate';await assert.rejects(make(changed),/UNAPPROVED_CHANGE/);
  await policy.close();await snapshot.close();await next.close();current={...form,values};
  const fresh=await browser.newPage();await fresh.route('**/*',r=>{const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,workspace'};
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});if(r.request().method()!=='GET'){writes++;return r.abort();}
   return r.fulfill(r.request().url().includes('/api/project/')?{headers,json:r.request().url().includes('/0/forms')?
    {isSubmitted:false,pages:[{page_idx:0}],forms:[],values:{basic:[{sections:[{title:'이메일',value:'synthetic@example.test'}]}]}}:current}:{contentType:'text/html',body:''});});
  await fresh.goto(target.pageUrl);await fresh.evaluate(()=>{sessionStorage.setItem('access_token','"synthetic"');sessionStorage.setItem('workspace','"synthetic"')});
  assert.equal((await readGenericFairyExpectations(fresh,[expected])).fields[0].status,'exact_match');
  current.values.university_9[1].sections[0].value='enrolled';assert.equal((await readGenericFairyExpectations(fresh,[expected])).fields[0].status,'mismatch');
  await page.locator(`input[name="${name}"]`).first().evaluate(e=>e.parentElement.append(e.cloneNode()));
  await assert.rejects(captureGenericActionPage(page,context),/PROTOCOL_RADIO_CHANGED/);assert.equal(writes,0);
 }finally{await browser.close();}
});
