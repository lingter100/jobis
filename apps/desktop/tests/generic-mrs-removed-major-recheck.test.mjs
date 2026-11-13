import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {genericHash} from '../src/generic-action-policy.mjs';
import {recheckMrsSelectionEffect,recordMrsSelectionRecheck} from '../src/generic-mrs-selection-recheck.mjs';

test('앱이 추가한 미확인 마지막 전공 행만 제거된 미적용 상태로 대조한다',async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,coverage;
 try{
  const page=await browser.newPage(),origin='https://wins21.recruiter.co.kr',url=origin+'/v1/applicant/resume-form/12?step=2';let writes=0;
  const config={item:{childrenItemList:[{itemSn:141,sn:71,title:'대학교',activeStatus:'ACTIVE',childrenItemList:[
   {itemSn:1047,title:'전공명',questionType:'SEARCH',activeStatus:'ACTIVE',searchQuestion:{placeholder:'전공 검색'}}]}]}};
  const answer={recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[]}};
  const row='<div class="major"><button type="button"><svg></svg></button><div><input placeholder="전공 검색"></div></div>';
  await page.route('**/*',route=>{if(route.request().method()!=='GET'){writes++;return route.abort();}
   return route.request().url().startsWith('https://api-mrs-apl.recruiter.co.kr')?route.fulfill({json:route.request().url().includes('/resume/item?')?config:answer,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}}):
    route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><section id="71"><div><div><p mandatorytype="OPTION">- 대학교</p></div><div><span aria-hidden="true">전공</span><div><p>전공</p></div><div>'+row+row+'</div></div></div></section>'});});
  await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  const protocol=await createGenericMrsProtocol({page,journal:{},persist:async()=>{},assertCurrent:async()=>{}});
  snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol});
  coverage=createGenericCoverage();await coverage.observe(snapshot,1);
  const target=[...snapshot.targets.values()].find(t=>t.meta.name==='학력 1 대학교 전공 2 전공명');assert.ok(target);
  const material={kind:'profile',sourceRecordRef:'profile:demo',ownerId:'1',jobId:'job',approved:true,materialRef:'profile:demo:major',revision:'1',text:'승인 전공',sha256:genericHash('승인 전공')};
  const receipt={operationId:'b'.repeat(64),action:'fill',status:'needs_review',sourceScopeKey:coverage.scope(snapshot,target.element.ref),materialRef:material.materialRef,
   sourceSha256:material.sha256,pageRevision:snapshot.observation.pageRevision,elementRef:target.element.ref,writeAttempted:true,submissionAuthorized:false,errorCode:'PC_INPUT_SEARCH_REQUIRES_REVIEW'};
  const held={session:{page},journal:{protocol:protocol.state,siteSessionId:'session'},protocol,coverage,knownMaterials:new Map([[material.materialRef,material]]),device:{ownerId:'1'},job:{id:'job'}};
  const args={row:held,receipt,observation:{ownerId:'1',jobId:'job',request:{siteSessionId:'session',sequence:1,pageRevision:receipt.pageRevision,elements:snapshot.observation.elements}},assertOwner:async()=>{}};
  await page.locator('.major').last().locator('input').fill(material.text);
  recordMrsSelectionRecheck(held,await recheckMrsSelectionEffect(args));
  const prior=structuredClone(held.journal.readbackExpectations);
  // 시험 양식에서 미확인 행을 제거한다. 재확인 함수 자체는 쓰기를 하지 않는다.
  await page.locator('.major').last().evaluate(e=>e.remove());
  await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
  protocol.state.repeatedRows=[{nested:true,sn:71,index:0,count:1}];
  const result=await recheckMrsSelectionEffect(args);assert.equal(result.removedUnappliedRow,true);assert.equal(result.expected.notApplied,true);assert.equal(result.proof.writeAttempted,false);
  recordMrsSelectionRecheck(held,result);assert.deepEqual(held.journal.readbackExpectations,prior);assert.equal(held.journal.removedUnappliedRows.length,1);
  protocol.state.fields.confirmed={binding:target.protocolBinding};await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);delete protocol.state.fields.confirmed;
  protocol.state.before.answer.stepResumeItemAnswerDto.collegeGroupAnswers=[{collegeMajorList:[{},{}]}];
  await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
  assert.equal(writes,0);
 }finally{await snapshot?.close();await coverage?.close();await browser.close();}
});
