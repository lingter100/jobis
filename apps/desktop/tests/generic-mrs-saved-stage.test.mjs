import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';
import {handleInputDialog} from '../src/input-navigation-guard.mjs';

for(const mode of ['clean','untracked','changed-config','changed-principal','late-edit'])test('저장된 단계의 읽기 이동: '+mode,async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,policy;let writes=0;
 const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/123?step=1');
 const original={recruitNoticeSn:123,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic'}}};
 try{
  const context=await browser.newContext(),page=await context.newPage(),journal={};let unloads=0;
  page.on('dialog',d=>{if(d.type()==='beforeunload')unloads++;void handleInputDialog(page,d);});
  await page.route('**/*',route=>{
   const r=route.request(),u=new URL(r.url()),headers={'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization'};
   if(r.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(r.method()!=='GET'){writes++;return route.abort();}
   if(u.hostname==='api-mrs-apl.recruiter.co.kr'){
    if(u.pathname.endsWith('/resume/item'))return route.fulfill({headers,json:{item:{sn:u.searchParams.get('stepItemSn')==='1'?501:mode==='changed-config'?999:502,itemSn:1,title:'단계',childrenItemList:[]}}});
    const changed=mode==='changed-principal'&&page.url().endsWith('step=2');
    return route.fulfill({headers,json:changed?{...original,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'other'}}}:original});
   }
   return route.fulfill({contentType:'text/html;charset=utf-8',body:`<script>localStorage.setItem('nmrs-access-token','synthetic');window.onbeforeunload=e=>{e.preventDefault();e.returnValue='';}</script>
    <nav><button data-testid="resume-form-stepper-item" data-step-sn="501">단계 A</button><button data-testid="resume-form-stepper-item" data-step-sn="502">단계 B</button><button data-testid="resume-form-stepper-item" data-step-sn="Infinity">최종 제출</button></nav>
    <input aria-label="보존 값" readonly value="synthetic"><input aria-label="선택 항목" value="${mode==='untracked'?'unapproved':''}">
    <button type="button" onclick="fetch('${target.saveUrl}',{method:'PUT',body:'must not run'})">다음</button>`});
  });
  await page.goto(target.pageUrl);
  await page.locator('body').click();
  const protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
  const scope={ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',allowedOrigin:'https://wins21.recruiter.co.kr',assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context,page,allowedOrigin:scope.allowedOrigin,readOrigins:protocol.readOrigins,
   assertCurrent:async()=>{},assertPublicUrl:async()=>{},verifyRequest:protocol.verifyRequest,
   authorize:async plan=>({leaseId:'cpu',requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+60000).toISOString(),requests:[]})});
  snapshot=await captureGenericActionPage(page,scope);const next=snapshot.observation.elements.find(x=>x.name==='다음');
  const checkAction=async plan=>{const lease=await policy.checkAction(plan),consume=lease.consume;
   lease.consume=async()=>{await consume();if(mode==='late-edit')await page.getByRole('textbox',{name:'선택 항목',exact:true}).fill('late-unapproved');};return lease;};
  const run=()=>executeGenericAction({page,snapshot,action:{action:'click',element_ref:next.ref},checkAction,
   journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  if(['untracked','late-edit'].includes(mode)){await assert.rejects(run,mode==='untracked'?/UNSAVED_STAGE/:/PAGE_CHANGED/);assert.equal(page.url(),target.pageUrl);}
  else{
   const receipt=await run();assert.equal(receipt.network.writeRequests,0);assert.equal(receipt.stepSaveRequested,undefined);
   assert.equal(receipt.readOnlyStepNavigation.mode,'saved_stage_read_only');
   let refreshed=0;
   const refresh={url:()=>new URL(target.pageUrl).origin+'/jobflex-auth/v1/applicant/token',method:()=> 'POST',postData:()=>null,
    redirectedFrom:()=>null,isNavigationRequest:()=>false,frame:()=>page.mainFrame()};
   const refreshRoute={fetch:async()=>({ok:()=>true,status:()=>200}),fulfill:async()=>{refreshed++;}};
   assert.equal(await protocol.dispatchSessionMaintenance({request:refresh,route:refreshRoute}),true);
   assert.equal(refreshed,1);
   await assert.rejects(()=>protocol.dispatchSessionMaintenance({request:{...refresh,postData:()=> 'unexpected'},route:refreshRoute}),/LOGIN_REFRESH_CHANGED/);
   if(mode==='clean'){
    assert.equal(unloads,1);await protocol.advanceReadOnly(receipt);assert.equal(journal.protocol.target.step,'2');assert.equal(journal.navigationSteps.length,1);
    await assert.rejects(()=>protocol.dispatchSessionMaintenance({request:refresh,route:refreshRoute}),/LOGIN_REFRESH_CHANGED/);
    const nextProtocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
    assert.equal(nextProtocol.state.target.step,'2');
    await page.locator('body').click();
    await assert.rejects(()=>page.goto(target.pageUrl,{timeout:1500}),/ERR_ABORTED|Timeout/);
    assert.equal(new URL(page.url()).searchParams.get('step'),'2');assert.equal(unloads,2);
   }else await assert.rejects(()=>protocol.advanceReadOnly(receipt),/STEP_CHANGED/);
  }
  assert.equal(writes,0);
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
