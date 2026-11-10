import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {genericHash} from '../src/generic-action-policy.mjs';
import {eligibleMrsSelection,recheckMrsSelectionEffect,recordMrsSelectionRecheck} from '../src/generic-mrs-selection-recheck.mjs';

test('선택되지 않은 검색어는 입력 성공으로 바꾸지 않고 다른 검색어·선택 가능 결과는 거절한다',async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,coverage;
 try{
  const page=await browser.newPage(),origin='https://wins21.recruiter.co.kr',url=origin+'/v1/applicant/resume-form/12?step=2';let writes=0;
  const config={item:{childrenItemList:[{itemSn:141,sn:71,title:'대학교',activeStatus:'ACTIVE',childrenItemList:[
   {itemSn:1042,title:'학교명',questionType:'SEARCH',activeStatus:'ACTIVE',searchQuestion:{placeholder:'학교 검색'}}]}]}};
  const answer={recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[]}};
  await page.route('**/*',route=>{if(route.request().method()!=='GET'){writes++;return route.abort();}
   return route.request().url().startsWith('https://api-mrs-apl.recruiter.co.kr')?route.fulfill({json:route.request().url().includes('/resume/item?')?config:answer,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}}):
    route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><section id="71"><div><div><p mandatorytype="OPTION">- 대학교</p></div><div><span aria-hidden="true">학교정보</span><div><p>학교정보</p></div><div><input placeholder="학교 검색"><div id="dropdown-body"></div></div></div></div></section>'});});
  await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  const protocol=await createGenericMrsProtocol({page,journal:{},persist:async()=>{},assertCurrent:async()=>{}});
  snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol});
  coverage=createGenericCoverage();await coverage.observe(snapshot,1);
  const target=[...snapshot.targets.values()].find(t=>t.meta.name==='학력 1 대학교 학교명');assert.ok(target);
  const material={kind:'profile',sourceRecordRef:'profile:demo',ownerId:'1',jobId:'job',approved:true,materialRef:'profile:demo:school',revision:'1',text:'승인 학교',sha256:genericHash('승인 학교')};
  const receipt={operationId:'b'.repeat(64),action:'fill',status:'needs_review',sourceScopeKey:coverage.scope(snapshot,target.element.ref),materialRef:material.materialRef,
   sourceSha256:material.sha256,pageRevision:snapshot.observation.pageRevision,elementRef:target.element.ref,writeAttempted:true,submissionAuthorized:false,errorCode:'PC_INPUT_SEARCH_REQUIRES_REVIEW'};
  const original=structuredClone(receipt),row={session:{page},journal:{protocol:protocol.state,siteSessionId:'session'},protocol,coverage,knownMaterials:new Map([[material.materialRef,material]]),device:{ownerId:'1'},job:{id:'job'}};
  const args={row,receipt,observation:{ownerId:'1',jobId:'job',request:{siteSessionId:'session',sequence:1,pageRevision:receipt.pageRevision,elements:snapshot.observation.elements}},assertOwner:async()=>{}};
  assert.ok(eligibleMrsSelection(receipt));assert.ok(!eligibleMrsSelection({...receipt,network:{writeRequests:1}}));
  await page.locator('input').fill(material.text);
  const result=await recheckMrsSelectionEffect(args);recordMrsSelectionRecheck(row,result);
  assert.equal(result.rejected,true);assert.equal(result.expected.notApplied,true);assert.equal(result.expected.protocol.selection.labelVerified,false);
  assert.equal(Object.keys(protocol.state.fields).length,0);assert.deepEqual(receipt,original);assert.equal(writes,0);
  await page.locator('input').fill('다른 검색어');await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
  await page.locator('input').fill(material.text);
  await page.locator('[id="dropdown-body"]').evaluate((e,text)=>{const b=document.createElement('button');b.textContent=text;e.append(b);},material.text);
  const options=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol});
  try{assert.ok(options.observation.elements.some(e=>e.name==='학력 1 대학교 학교명'));assert.ok(!options.observation.elements.some(e=>e.name===material.text));}finally{await options.close();}
  await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
 }finally{await snapshot?.close();await coverage?.close();await browser.close();}
});

test('실패한 드롭다운은 같은 행의 승인 선택값을 읽어 확인하며 빈 값·다른 값·전송 실패는 거절한다',async()=>{
  const browser=await chromium.launch({headless:true});let snapshot,coverage;
  try{
    const page=await browser.newPage(),origin='https://wins21.recruiter.co.kr',url=origin+'/v1/applicant/resume-form/12?step=2';let writes=0;
    const config={item:{childrenItemList:[{itemSn:141,sn:71,title:'대학교',activeStatus:'ACTIVE',childrenItemList:[
      {itemSn:1043,title:'소재지',questionType:'SINGLE_SELECT',activeStatus:'ACTIVE',singleSelectQuestion:{questionSelectType:'DROP_DOWN',placeholder:'소재지 선택',contentList:[{label:'서울',value:'101',activeStatus:'ACTIVE'},{label:'대전',value:'106',activeStatus:'ACTIVE'}]}}]}]}};
    const answer={recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[]}};
    await page.route('**/*',route=>{if(route.request().method()!=='GET'){writes++;return route.abort();}
      return route.request().url().startsWith('https://api-mrs-apl.recruiter.co.kr')?route.fulfill({json:route.request().url().includes('/resume/item?')?config:answer,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}}):
        route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><section id="71"><div><div><p mandatorytype="OPTION">- 대학교</p></div><div><span aria-hidden="true">학교정보</span><div><p>학교정보</p></div><div><button type="button" id="location">소재지 선택</button></div></div></div></section>'});});
    await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
    const protocol=await createGenericMrsProtocol({page,journal:{},persist:async()=>{},assertCurrent:async()=>{}});
    snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol});
    coverage=createGenericCoverage();await coverage.observe(snapshot,1);
    const target=[...snapshot.targets.values()].find(t=>t.meta.name==='학력 1 대학교 소재지');assert.ok(target);
    // 열린 메뉴의 필터·선택 항목은 parent combobox의 공개 옵션으로 처리한다.
    await page.locator('#location').evaluate(e=>{const menu=document.createElement('div');menu.id='dropdown-body';menu.innerHTML='<input><button type="button">서울</button><button type="button">대전</button>';e.after(menu);});
    const menuSnapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol});
    try{
      assert.equal(menuSnapshot.observation.elements.filter(e=>e.name==='학력 1 대학교 소재지').length,1);
      assert.ok(!menuSnapshot.observation.elements.some(e=>e.tag==='input'&&e.name===''));
      assert.ok(!menuSnapshot.observation.elements.some(e=>e.name==='서울'||e.name==='대전'));
    }finally{await menuSnapshot.close();}
    const material={kind:'profile',sourceRecordRef:'profile:demo',ownerId:'1',jobId:'job',approved:true,materialRef:'profile:demo:location',revision:'1',text:'대전',sha256:genericHash('대전')};
    const receipt={operationId:'a'.repeat(64),action:'select',status:'needs_review',sourceScopeKey:coverage.scope(snapshot,target.element.ref),materialRef:material.materialRef,
      sourceSha256:material.sha256,pageRevision:snapshot.observation.pageRevision,elementRef:target.element.ref,writeAttempted:true,submissionAuthorized:false,errorCode:'PC_GENERIC_ACTION_UNCONFIRMED'};
    const original=structuredClone(receipt),row={session:{page},journal:{protocol:protocol.state,siteSessionId:'session'},protocol,coverage,knownMaterials:new Map([[material.materialRef,material]]),device:{ownerId:'1'},job:{id:'job'}};
    const args={row,receipt,observation:{ownerId:'1',jobId:'job',request:{siteSessionId:'session',sequence:1,pageRevision:receipt.pageRevision,elements:snapshot.observation.elements}},assertOwner:async()=>{}};
    assert.ok(eligibleMrsSelection(receipt));assert.ok(!eligibleMrsSelection({...receipt,action:'fill'}));
    assert.ok(!eligibleMrsSelection({...receipt,network:{writeRequests:1}}));
    await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
    await page.locator('#location').evaluate(e=>e.textContent='대전');
    recordMrsSelectionRecheck(row,await recheckMrsSelectionEffect(args));
    assert.equal(row.journal.effectRechecks.length,1);assert.deepEqual(receipt,original);assert.equal(writes,0);
    await page.locator('#location').evaluate(e=>e.textContent='서울');
    await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
  }finally{await snapshot?.close();await coverage?.close();await browser.close();}
});


test('선택지에 없는 원본은 실행 전에 거절하고 과거 실패의 빈칸은 미확인으로 재개한다',async()=>{
  const browser=await chromium.launch({headless:true});let snapshot,coverage;
  try{
    const page=await browser.newPage(),origin='https://wins21.recruiter.co.kr',url=origin+'/v1/applicant/resume-form/12?step=2';let writes=0;
    const config={item:{childrenItemList:[{itemSn:141,sn:71,title:'대학교',activeStatus:'ACTIVE',childrenItemList:[
      {itemSn:1043,title:'소재지',questionType:'SINGLE_SELECT',activeStatus:'ACTIVE',singleSelectQuestion:{questionSelectType:'DROP_DOWN',placeholder:'소재지 선택',contentList:[{label:'서울',value:'101',activeStatus:'ACTIVE'},{label:'대전',value:'106',activeStatus:'ACTIVE'}]}}]}]}};
    const answer={recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[]}};
    await page.route('**/*',route=>{if(route.request().method()!=='GET'){writes++;return route.abort();}
      return route.request().url().startsWith('https://api-mrs-apl.recruiter.co.kr')?route.fulfill({json:route.request().url().includes('/resume/item?')?config:answer,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}}):
        route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><section id="71"><div><div><p mandatorytype="OPTION">- 대학교</p></div><div><span aria-hidden="true">학교정보</span><div><p>학교정보</p></div><div><button type="button" id="location">소재지 선택</button></div></div></div></section>'});});
    await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
    const protocol=await createGenericMrsProtocol({page,journal:{},persist:async()=>{},assertCurrent:async()=>{}});
    snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol});
    coverage=createGenericCoverage();await coverage.observe(snapshot,1);
    const target=[...snapshot.targets.values()].find(t=>t.meta.name==='학력 1 대학교 소재지');assert.ok(target);
    const material={kind:'profile',sourceRecordRef:'profile:demo',ownerId:'1',jobId:'job',approved:true,materialRef:'profile:demo:location',revision:'1',text:'상위 분류',sha256:genericHash('상위 분류')};
    const receipt={operationId:'a'.repeat(64),action:'select',status:'needs_review',sourceScopeKey:coverage.scope(snapshot,target.element.ref),materialRef:material.materialRef,
      sourceSha256:material.sha256,pageRevision:snapshot.observation.pageRevision,elementRef:target.element.ref,writeAttempted:true,submissionAuthorized:false,errorCode:'PC_INPUT_OPTION_REQUIRES_REVIEW'};
    const original=structuredClone(receipt),row={session:{page},journal:{protocol:protocol.state,siteSessionId:'session'},protocol,coverage,knownMaterials:new Map([[material.materialRef,material]]),device:{ownerId:'1'},job:{id:'job'}};
    const args={row,receipt,observation:{ownerId:'1',jobId:'job',request:{siteSessionId:'session',sequence:1,pageRevision:receipt.pageRevision,elements:snapshot.observation.elements}},assertOwner:async()=>{}};
    assert.ok(eligibleMrsSelection(receipt));assert.ok(!eligibleMrsSelection({...receipt,action:'fill'}));
    assert.ok(!eligibleMrsSelection({...receipt,network:{writeRequests:1}}));
    let authorized=0,begun=0;
    await assert.rejects(()=>executeGenericAction({page,snapshot,action:{action:'select',element_ref:target.element.ref},
      resolveMaterial:async()=>material,checkAction:async()=>{authorized++;throw Error('UNEXPECTED');},
      journal:{begin:async()=>{begun++;},complete:async()=>{}}}),/WEB_ACTION_MATERIAL_UNCERTAIN/);
    assert.equal(authorized,0);assert.equal(begun,0);
    const result=await recheckMrsSelectionEffect(args);recordMrsSelectionRecheck(row,result);
    assert.equal(result.rejected,true);assert.equal(result.proof.verification,'same_live_rejected_option');
    assert.equal(row.coverage.state.fields.find(f=>f.fieldKey===result.field.fieldKey).status,'ambiguous');
    assert.equal(Object.keys(protocol.state.fields).length,0);assert.equal(row.journal.optionalNoMaterial.length,1);
    assert.equal(row.journal.readbackExpectations[0].notApplied,true);
    assert.deepEqual(receipt,original);assert.equal(writes,0);
    await page.locator('#location').evaluate(e=>e.textContent='서울');
    await assert.rejects(()=>recheckMrsSelectionEffect(args),/RESUME_SELECTION_UNCONFIRMED/);
  }finally{await snapshot?.close();await coverage?.close();await browser.close();}
});

