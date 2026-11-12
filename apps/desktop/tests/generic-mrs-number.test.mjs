import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';

test('공개 숫자 계약과 decimal 표시가 있는 소수 입력만 암묵 step을 보정한다',async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,policy;
 const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2');
 const config={item:{childrenItemList:[{activeStatus:'ACTIVE',itemSn:141,sn:71,title:'대학교',childrenItemList:[
  {activeStatus:'ACTIVE',itemSn:110103,title:'평점값',questionType:'NUMBER',numberQuestion:{placeholder:'평점'}},
 ]}]}};
 const answer={recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[{collegeGrade:{score:null}}]}};
 const journal={protocol:{adapter:'mrs-step.v1',target,before:{config,answer,principal:{stepResumeItemAnswerDto:{}}},fields:{},uploads:{}}};
 try{
  const page=await browser.newPage();await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:`<meta charset="utf-8"><section id="71"><div><div><p mandatorytype="OPTION">- 대학교</p></div><div><span aria-hidden="true">학업성적</span><div><p>학업성적</p></div><div><input name="collegeGroupAnswers.0.collegeGrade.score" type="number" inputmode="decimal" placeholder="평점"></div></div></div></section>`}));
  await page.goto(target.pageUrl);
  const protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
  const context={ownerId:'owner',jobId:'job',siteSessionId:'session',allowedOrigin:new URL(target.pageUrl).origin,assertCurrent:async()=>{},protocol};
  let grants=0;
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,assertPublicUrl:async()=>{},assertCurrent:async()=>{},authorize:async plan=>{
   grants++;return {requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]};
  }});
  const material={approved:true,ownerId:'owner',jobId:'job',materialRef:'profile:score',revision:'1',kind:'profile',text:'3.8',sha256:genericHash('3.8')};
  const run=async()=>{
   snapshot=await captureGenericActionPage(page,context);
   const t=[...snapshot.targets.values()].find(t=>t.protocolBinding?.complex?.mode==='number');assert.ok(t);
   try{return await executeGenericAction({page,snapshot,action:{action:'fill',element_ref:t.element.ref},checkAction:policy.checkAction,
    resolveMaterial:async()=>material,journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
   }finally{await snapshot.close();snapshot=null;}
  };
  for(const attributes of [{step:'1'},{max:'3'},{min:'4'},{inputmode:'numeric'}]){
   await page.locator('input').evaluate((e,attrs)=>{for(const k of ['step','min','max'])e.removeAttribute(k);e.setAttribute('inputmode','decimal');for(const [k,v]of Object.entries(attrs))e.setAttribute(k,v);},attributes);
   await assert.rejects(run,/PC_GENERIC_NATIVE_CONSTRAINT_MISMATCH/);assert.equal(grants,0);assert.equal(await page.locator('input').inputValue(),'');
  }
  await page.locator('input').evaluate(e=>{for(const k of ['step','min','max'])e.removeAttribute(k);e.setAttribute('inputmode','decimal');});
  const actual=protocol.allowImplicitDecimalStep;protocol.allowImplicitDecimalStep=()=>false;
  await assert.rejects(run,/PC_GENERIC_NATIVE_CONSTRAINT_MISMATCH/);assert.equal(grants,0);
  protocol.allowImplicitDecimalStep=actual;
  const receipt=await run();assert.equal(receipt.verified,true);assert.equal(grants,1);
  assert.equal(await page.locator('input').inputValue(),'3.8');assert.equal(await page.locator('input').getAttribute('step'),null);
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
