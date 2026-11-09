import test from 'node:test';
import assert from 'node:assert/strict';
import {mrsBasicCatalog,mrsBasicStored} from '../src/mrs-basic-fields.mjs';
import {chromium} from 'playwright';
import {selectMrsBasicTarget,readMrsBasicTarget} from '../src/mrs-basic-dom.mjs';
import {buildMrsDraftPlan,mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {mrsTarget,mrsHash} from '../src/mrs-transfer.mjs';

const config={item:{itemSn:104,sn:1,title:'지원분야',activeStatus:'ACTIVE'},jobisRecruitSectors:{applyPermitNumber:1,mandatoryApplyNumber:1,
 recruitSectorHeaderList:['모집직무'],recruitSectorList:[{depth:0,children:[],companyRecruitCode:41,recruitCodeName:'개발'},{depth:0,children:[],companyRecruitCode:72,recruitCodeName:'운영'}]}};
test('현재 공고의 공개 직무 이름·코드만 선택하고 다른 직무·복수 계층을 추측하지 않는다',()=>{
 const [spec]=mrsBasicCatalog(config);assert.equal(spec.placeholder,'모집직무');assert.equal(spec.label,'지원분야 · 모집직무');
 assert.equal(mrsBasicStored([],spec),'');assert.equal(mrsBasicStored([{companyRecruitCodeList:[72]}],spec),'운영');
 for(const value of [[{companyRecruitCodeList:[99]}],[{companyRecruitCodeList:[41,72]}],[{companyRecruitCodeList:[41],other:true}]])
  assert.throws(()=>mrsBasicStored(value,spec),/INPUT_NOT_READY/);
 const nested=structuredClone(config);nested.jobisRecruitSectors.recruitSectorList[0].children=[{depth:1}];
 assert.throws(()=>mrsBasicCatalog(nested),/STRUCTURE_UNSUPPORTED/);
 const duplicate=structuredClone(config);duplicate.jobisRecruitSectors.recruitSectorList[1].recruitCodeName='개발';assert.throws(()=>mrsBasicCatalog(duplicate));
});

test('직무 메뉴를 승인 원문으로 선택하고 저장 DTO·새 읽기값의 같은 코드 연결을 검증한다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();await page.setContent('<div id="1"><button id="field">모집직무</button><div id="dropdown-body" hidden><button>개발</button><button>운영</button></div></div>');
  await page.evaluate(()=>{const field=document.querySelector('#field'),menu=document.querySelector('#dropdown-body');
   field.onclick=()=>{menu.hidden=false;};for(const option of menu.children)option.onclick=()=>{field.textContent=option.textContent;menu.hidden=true;};});
  const [basic]=mrsBasicCatalog(config),handle=await page.locator('#field').elementHandle();
  const t={handle,protocolBinding:{basic}};assert.equal((await readMrsBasicTarget(t)).value,'');
  await selectMrsBasicTarget(page,t,'운영',async()=>{});assert.equal((await readMrsBasicTarget(t)).value,'운영');
  const initial={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic'},applySectorGroupAnswers:{applySectorList:[]}}};
  const before={answer:initial,principal:initial,config},saved=structuredClone(initial);saved.stepResumeItemAnswerDto.applySectorGroupAnswers.applySectorList=[{companyRecruitCodeList:[72]}];
  const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1');
  const args={target,before,body:Buffer.from(JSON.stringify(saved)),snapshot:{targets:new Map([['field',{field:{kind:'TEXT',label:basic.label},mrsBasic:basic,meta:{platformBinding:{platform:'mrs2',name:basic.name}},state:{value:'운영'}}]])},receipts:[{fieldRef:'field',inputVerified:true,persisted:false,submissionAuthorized:false,sha256:mrsHash('운영')}],proofFor:()=>null};
  const plan=buildMrsDraftPlan(args);assert.deepEqual(mrsDraftManifest({answer:saved,principal:saved,config},target,plan.private.fields),plan.after);
  saved.stepResumeItemAnswerDto.applySectorGroupAnswers.applySectorList[0].companyRecruitCodeList=[41];
  assert.throws(()=>buildMrsDraftPlan({...args,body:Buffer.from(JSON.stringify(saved))}),/INPUT_NOT_READY/);
 }finally{await browser.close();}
});
