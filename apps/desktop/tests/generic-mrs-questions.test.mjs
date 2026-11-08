import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {mrsQuestionCatalog} from '../src/mrs-question-fields.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {genericReadbackExpectation} from '../src/generic-action-readback.mjs';
import {readGenericMrsExpectations} from '../src/generic-mrs-readback.mjs';
import {genericHash,genericPlanDigest,createGenericActionPolicy} from '../src/generic-action-policy.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';
import {modelElements} from '../src/generic-action-observation.mjs';

const config={item:{itemSn:4,childrenItemList:[{itemSn:176,sn:70,activeStatus:'ACTIVE',childrenItemList:[
 {itemSn:9001,sn:71,title:'합성 문항: 저장된 답변을 그대로 입력하세요.',questionType:'DESCRIPTIVE',activeStatus:'ACTIVE',
  descriptiveQuestion:{sn:8,questionDescriptiveType:'SINGLE_INPUT_MULTI_LINE',contentList:[{sn:9,minLength:2,maxLength:80}]}}
]}]}};

test('공고별 문항 번호·분량은 현재 설정에서 읽고 중복·지원하지 않는 문항을 거절한다',()=>{
 const rows=mrsQuestionCatalog(config);assert.equal(rows.length,1);assert.equal(rows[0].name,'selfIntroductionGroupAnswer.additionalQuestionAnswers.questionDescriptiveAnswerList.questionSn-8.contentSn-9');
 const duplicate=structuredClone(config);duplicate.item.childrenItemList[0].childrenItemList.push(duplicate.item.childrenItemList[0].childrenItemList[0]);
 assert.throws(()=>mrsQuestionCatalog(duplicate),/QUESTION_CHANGED/);
 const changed=structuredClone(config);changed.item.childrenItemList[0].childrenItemList[0].descriptiveQuestion.contentList[0].maxLength=1;
 assert.throws(()=>mrsQuestionCatalog(changed),/QUESTION_CHANGED/);
});

test('공통 실행기로 자소서 원문을 입력하고 저장 본문·새 연결 원문을 대조한다',{timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true}),target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=4');
 const q=mrsQuestionCatalog(config)[0],text='합성 답변입니다.\n줄바꿈과 내용은 그대로 유지합니다.';
 const principal={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic'}}};
 let saved={recruitNoticeSn:12,stepResumeItemAnswerDto:{selfIntroductionGroupAnswer:{additionalQuestionAnswers:{questionDescriptiveAnswerList:[{questionSn:8,answerContentsList:[{questionContentsSn:9,answerContents:''}]}]}}}};
 const headers={'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization'};
 const setup=async()=>{const context=await browser.newContext(),page=await context.newPage();
  await page.route('**/*',route=>{const r=route.request();assert.equal(r.method(),'GET');
   if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:r.url().includes('/step1?')?principal:saved,headers});
   return route.fulfill({body:`<meta charset="utf-8"><div id="70"><label>${q.label}<textarea name="${q.name}"></textarea></label></div>`,contentType:'text/html'});});
  await page.goto(target.pageUrl);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));return{page,context};};
 let snapshot,policy;try{
  const {page}=await setup(),journal={},protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
  const context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:'https://wins21.recruiter.co.kr',assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,readOrigins:protocol.readOrigins,assertPublicUrl:async()=>{},assertCurrent:async()=>{},
   authorize:async plan=>({requestSha256:genericPlanDigest(plan),leaseId:'synthetic',requests:[],expiresAt:new Date(Date.now()+30000).toISOString()})});
  snapshot=await captureGenericActionPage(page,context);const t=[...snapshot.targets.values()].find(t=>t.meta.name===q.label);assert.ok(t);
  assert.equal(t.meta.required,true);assert.ok(t.meta.limits.some(l=>l.max===80));
  const wire=modelElements(snapshot.observation).find(e=>e.ref===t.element.ref);
  assert.equal(wire.max_length,80);assert.ok(wire.limits.every(l=>['native','displayed'].includes(l.basis)));
  const material={kind:'answer',approved:true,ownerId:'1',jobId:'job',revision:'1',materialRef:'answer:synthetic',text,sha256:genericHash(text)};
  const receipt=await executeGenericAction({page,snapshot,action:{action:'fill',element_ref:t.element.ref},resolveMaterial:async()=>material,
   checkAction:policy.checkAction,
   journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  assert.equal(await page.locator('textarea').inputValue(),text);await protocol.record(snapshot,receipt,material);
  const expected=await genericReadbackExpectation(snapshot,receipt,material),payload=structuredClone(saved);
  payload.stepResumeItemAnswerDto.selfIntroductionGroupAnswer.additionalQuestionAnswers.questionDescriptiveAnswerList[0].answerContentsList[0].answerContents=text;
  const body=Buffer.from(JSON.stringify(payload));const verified=await protocol.verifyRequest({request:{url:()=>target.saveUrl,method:()=>'PUT',postDataBuffer:()=>body,
   headers:()=>({'content-type':'application/json'}),redirectedFrom:()=>null,isNavigationRequest:()=>false,frame:()=>page.mainFrame()},
   plan:{pageUrl:target.pageUrl,action:{element_ref:'save'}},evidence:{mrs:true,mrsDraft:true}});
  assert.equal(verified.proof.originalPreserved,true);saved=payload;
  const fresh=await setup();try{const r=await readGenericMrsExpectations(fresh.page,[expected]);assert.equal(r.fields[0].status,'exact_match');protocol.verifyReadbackPreservation(r.current);
   saved=structuredClone(payload);saved.stepResumeItemAnswerDto.selfIntroductionGroupAnswer.additionalQuestionAnswers.questionDescriptiveAnswerList[0].answerContentsList[0].answerContents='변경됨';
   assert.equal((await readGenericMrsExpectations(fresh.page,[expected])).fields[0].status,'mismatch');
  }finally{await fresh.context.close();}
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
