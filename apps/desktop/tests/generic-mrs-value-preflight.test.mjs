import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {verifyMrsMaterial} from '../src/generic-mrs-repeat-policy.mjs';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {genericHash} from '../src/generic-action-policy.mjs';
import {eligibleMrsSelection,recheckMrsSelectionEffect,recordMrsSelectionRecheck} from '../src/generic-mrs-selection-recheck.mjs';

test('숫자와 날짜 계약은 원문을 고치지 않고 불일치를 실행 전에 거절한다',()=>{
 const verify=(mode,text)=>verifyMrsMaterial({fields:{}},{protocolBinding:{complex:{mode,part:0}}},{text});
 for(const [mode,text] of [['number','컴퓨터공학과'],['number','NaN'],['number',''],['day','2023-02-29'],['day','2024-02'],['month','학교명']])
  assert.throws(()=>verify(mode,text),/WEB_ACTION_MATERIAL_UNCERTAIN/);
 for(const [mode,text] of [['number','0'],['number','4.23'],['day','2024-02-29'],['month','2024-02-29'],['text','컴퓨터공학과']])
  assert.doesNotThrow(()=>verify(mode,text));
});

test('숫자칸 오매칭은 실행권 없이 거절하고 과거 실패는 빈 상태에서만 미적용으로 재개한다',async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,coverage;
 try{
  const page=await browser.newPage(),origin='https://wins21.recruiter.co.kr',url=origin+'/v1/applicant/resume-form/12?step=3';let writes=0;
  const config={item:{childrenItemList:[{itemSn:171,sn:71,title:'교육이수사항',activeStatus:'ACTIVE',childrenItemList:[
   {itemSn:1186,title:'교육시간',questionType:'NUMBER',activeStatus:'ACTIVE',numberQuestion:{placeholder:'교육시간',questionNumberType:'INTEGER'}}]}]}};
  const answer={recruitNoticeSn:12,stepResumeItemAnswerDto:{educationAnswers:[]}};
  await page.route('**/*',route=>{if(route.request().method()!=='GET'){writes++;return route.abort();}
   return route.request().url().startsWith('https://api-mrs-apl.recruiter.co.kr')?route.fulfill({json:route.request().url().includes('/resume/item?')?config:answer,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}}):
    route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><section id="71"><div><div><p mandatorytype="OPTION">- 교육이수사항</p></div><div><span aria-hidden="true">교육시간</span><div><p>교육시간</p></div><div><input name="educationAnswers.0.time" placeholder="교육시간"></div></div></div></section>'});});
  await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  const protocol=await createGenericMrsProtocol({page,journal:{},persist:async()=>{},assertCurrent:async()=>{}});
  snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol});
  coverage=createGenericCoverage();await coverage.observe(snapshot,1);
  const target=[...snapshot.targets.values()].find(t=>t.meta.name==='교육 1 교육이수사항 교육시간');assert.ok(target);
  const material={kind:'profile',sourceRecordRef:'profile:demo',ownerId:'1',jobId:'job',approved:true,materialRef:'profile:demo:name',revision:'1',text:'교육명',sha256:genericHash('교육명')};
  let authorized=0,begun=0;
  await assert.rejects(()=>executeGenericAction({page,snapshot,action:{action:'fill',element_ref:target.element.ref},context:{ownerId:'1',jobId:'job',protocol},
   resolveMaterial:async()=>material,checkAction:async()=>{authorized++;throw Error('UNEXPECTED');},journal:{begin:async()=>{begun++;},complete:async()=>{}}}),/WEB_ACTION_MATERIAL_UNCERTAIN/);
  assert.equal(authorized,0);assert.equal(begun,0);assert.equal(await page.locator('input').inputValue(),'');
  const receipt={operationId:'b'.repeat(64),action:'fill',status:'needs_review',sourceScopeKey:coverage.scope(snapshot,target.element.ref),materialRef:material.materialRef,
   sourceSha256:material.sha256,pageRevision:snapshot.observation.pageRevision,elementRef:target.element.ref,writeAttempted:true,submissionAuthorized:false,errorCode:'PC_INPUT_NUMBER_INVALID'};
  const original=structuredClone(receipt),row={session:{page},journal:{protocol:protocol.state,siteSessionId:'session'},protocol,coverage,knownMaterials:new Map([[material.materialRef,material]]),device:{ownerId:'1'},job:{id:'job'}};
  const args={row,receipt,observation:{ownerId:'1',jobId:'job',request:{siteSessionId:'session',sequence:1,pageRevision:receipt.pageRevision,elements:snapshot.observation.elements}},assertOwner:async()=>{}};
  assert.ok(eligibleMrsSelection(receipt));assert.ok(!eligibleMrsSelection({...receipt,network:{writeRequests:1}}));
  const result=await recheckMrsSelectionEffect(args);recordMrsSelectionRecheck(row,result);
  assert.deepEqual(result.expected.protocol.binding,target.protocolBinding);
  assert.equal(result.proof.verification,'same_live_rejected_value');assert.equal(result.expected.notApplied,true);
  assert.equal(Object.keys(protocol.state.fields).length,0);assert.equal(result.field.status,'ambiguous');assert.deepEqual(receipt,original);assert.equal(writes,0);
  await page.locator('input').fill('20');await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
  await page.locator('input').fill('');material.text='20';material.sha256=genericHash('20');receipt.sourceSha256=material.sha256;
  await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
 }finally{await snapshot?.close();await coverage?.close();await browser.close();}
});
