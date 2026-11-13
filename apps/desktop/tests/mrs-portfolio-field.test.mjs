import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mrsPortfolioCatalog,describeMrsPortfolioControl} from '../src/mrs-portfolio-field.mjs';
import {mrsFileBinding,mrsTarget,mrsHash} from '../src/mrs-transfer.mjs';
import {buildMrsDraftPlan,mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
const item=(itemSn,sn,title,childrenItemList=[],extra={})=>({itemSn,sn,title,activeStatus:'ACTIVE',childrenItemList,...extra});
const config={item:item(2,20,'학력 및 경력',[item(100032,30,'포트폴리오',[item(156,40,'포트폴리오',[item(110802,50,'첨부파일 추가',[],{questionType:'ATTACH_FILE'})])])])};
const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2');
const before={config,answer:{recruitNoticeSn:12,stepResumeItemAnswerDto:{portfolioGroupAnswer:{portfolioFileAnswers:[]},unrelated:'keep'}},principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic'}}}};
const field={kind:'FILE',label:'포트폴리오',filePurpose:'PORTFOLIO',fileIndex:0};
test('파일/URL 대안 행도 공개 설정과 같은 행으로 관찰하고 파일 선택 버튼을 중복 행동으로 만들지 않는다',async()=>{
 const browser=await chromium.launch({headless:true});let snapshot;
 try{const page=await browser.newPage();await page.route('**/*',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:'<div id="30"><div><button type="button">첨부파일 추가</button><input type="file" style="display:none"><input name="portfolioGroupAnswer.portfolioFileAnswers.0.url" placeholder="첨부파일을 추가하거나 URL을 입력해주세요."></div></div>'}));await page.goto(target.pageUrl);
 const journal={protocol:{adapter:'mrs-step.v1',target,before,fields:{},uploads:{}}};
 const protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
 snapshot=await captureGenericActionPage(page,{allowedOrigin:'https://wins21.recruiter.co.kr',ownerId:'1',jobId:'job',siteSessionId:'s',assertCurrent:async()=>{},protocol});
 const files=[...snapshot.targets.values()].filter(t=>t.meta.type==='file');assert.equal(files.length,1);assert.equal(files[0].meta.name,'포트폴리오 1 파일 첨부');assert.equal(files[0].protocolBinding.systemItem,110802);
 assert.equal(snapshot.observation.elements.some(e=>e.tag==='button'),false);assert.equal(snapshot.observation.elements.length,2);
 await page.locator('input[type=text],input:not([type])').fill('https://example.test/portfolio');await snapshot.close();snapshot=null;
 await assert.rejects(captureGenericActionPage(page,{allowedOrigin:'https://wins21.recruiter.co.kr',ownerId:'1',jobId:'job',siteSessionId:'s',assertCurrent:async()=>{},protocol}),/EXISTING_FILE_REQUIRES_REVIEW/);
 await page.locator('[id="30"]').evaluate(e=>e.hidden=true);assert.equal(await page.locator('input[type=file]').evaluate(describeMrsPortfolioControl,mrsPortfolioCatalog(config)),null);
 }finally{await snapshot?.close();await browser.close();}
});
test('포트폴리오 원본 참조만 저장하고 다른 URL/행/파일 변경은 거절한다',()=>{
 const binding=mrsFileBinding(config,field);assert.deepEqual(binding.path,['portfolioGroupAnswer','portfolioFileAnswers','0','resumePortfolioFile']);
 const sha256=mrsHash('synthetic PDF'),proof={uid:'test-file',name:'portfolio.pdf',size:13,sha256,systemItem:110802};
 const file={attachFileUid:proof.uid,attachFileName:proof.name};
 const payload={recruitNoticeSn:12,stepResumeItemAnswerDto:{...before.answer.stepResumeItemAnswerDto,portfolioGroupAnswer:{portfolioFileAnswers:[{url:null,resumePortfolioFile:file}]}}};
 const args={target,before,body:Buffer.from(JSON.stringify(payload)),snapshot:{targets:new Map([['file',{field,meta:{platformBinding:{platform:'mrs2',name:binding.path.join('.')}},state:{value:[]}}]])},receipts:[{fieldRef:'file',sha256,inputVerified:true,persisted:false,submissionAuthorized:false}],proofFor:()=>proof};
 const plan=buildMrsDraftPlan(args);assert.equal(plan.private.fields.length,1);assert.deepEqual(mrsDraftManifest({...before,answer:payload},target,plan.private.fields,plan.private.assignedRows),plan.after);
 payload.stepResumeItemAnswerDto.portfolioGroupAnswer.portfolioFileAnswers[0].url='https://example.test/unapproved';assert.throws(()=>buildMrsDraftPlan({...args,body:Buffer.from(JSON.stringify(payload))}),/UNAPPROVED_CHANGE/);
 assert.throws(()=>mrsFileBinding(config,{...field,fileIndex:-1}),/FILE_FIELD_UNCONFIRMED/);
 const disabled=structuredClone(config);disabled.item.childrenItemList[0].activeStatus='INACTIVE';assert.throws(()=>mrsFileBinding(disabled,field),/FILE_FIELD_UNCONFIRMED/);
 assert.throws(()=>buildMrsDraftPlan({...args,proofFor:()=>({...proof,systemItem:143})}),/UPLOAD_REFERENCE_MISMATCH/);
});
