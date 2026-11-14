import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mrsCanonicalDate,mrsComplexCatalog,mrsComplexStored,mrsDomValue,applyMrsComplex,readMrsComplex,mrsRowElements,confirmedMrsComplex} from '../src/mrs-complex-fields.mjs';
import {buildMrsDraftPlan,mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {mrsTarget,mrsHash} from '../src/mrs-transfer.mjs';

const config={item:{childrenItemList:[{itemSn:141,sn:99,title:'대학교',activeStatus:'ACTIVE',childrenItemList:[
  {itemSn:1042,title:'학교명',questionType:'SEARCH',activeStatus:'ACTIVE',searchQuestion:{placeholder:'학교 검색'}},
  {itemSn:1039,title:'재학기간',questionType:'DATE',activeStatus:'ACTIVE',dateQuestion:{questionDateType:'PERIOD',questionDateFormat:'YEAR_MONTH',contentList:[{sortOrder:0,placeholder:'입학일'},{sortOrder:1,placeholder:'졸업일'}]}},
]}]}};

test('컴퓨터 역량의 실제 선택 코드와 자격 점수를 연결하고 없는 항목·임의 경로를 거절한다',()=>{
 const choice=(itemSn,title,questionSelectType,placeholder,value,label)=>({itemSn,title,activeStatus:'ACTIVE',questionType:'SINGLE_SELECT',
  singleSelectQuestion:{questionSelectType,placeholder,contentList:[{activeStatus:'ACTIVE',value,label}]}});
 const cfg={item:{childrenItemList:[{itemSn:169,sn:29,title:'컴퓨터활용능력',activeStatus:'ACTIVE',childrenItemList:[
  choice(1175,'활용구분','DROP_DOWN','구분','a','언어'),
  {itemSn:1176,title:'프로그램명',activeStatus:'ACTIVE',questionType:'TEXT',textQuestion:{placeholder:'프로그램명',maxLengthActiveStatus:'ACTIVE',maxLength:80}},
  choice(1177,'활용수준','TAB','수준','b','중급'),choice(1178,'사용기간','DROP_DOWN','기간','c','3년'),
 ]},{itemSn:1000005,sn:30,title:'자격증',activeStatus:'ACTIVE',childrenItemList:[
  {itemSn:1000010,title:'취득점수',activeStatus:'ACTIVE',questionType:'NUMBER',numberQuestion:{placeholder:'점수'}},
  {itemSn:1000011,title:'만점기준',activeStatus:'ACTIVE',questionType:'NUMBER',numberQuestion:{placeholder:'만점'}},
 ]}]}};
 const path='softwareSkillGroupAnswer.softWareSkillAnswers.0.';
 assert.equal(mrsComplexStored('a',confirmedMrsComplex(cfg,path+'softwareCategoryCodeSn')),'언어');
 assert.equal(mrsComplexStored('b',confirmedMrsComplex(cfg,path+'softwareLevelCodeSn')),'중급');
 assert.equal(mrsComplexStored('c',confirmedMrsComplex(cfg,path+'usedPeriod')),'3년');
 assert.equal(mrsComplexStored(80,confirmedMrsComplex(cfg,'licenseGroupAnswer.licenseAnswers.1.licenseScore.score')),'80');
 assert.throws(()=>mrsComplexStored('other',confirmedMrsComplex(cfg,path+'usedPeriod')));
 for(const bad of [path+'unknown',path+'__proto__','softwareSkillGroupAnswer.softWareSkillAnswers.100.softwareName',
  'softwareSkillGroupAnswer.softWareSkillAnswers.00.softwareName','languageGroupAnswer.languageExamAnswers.0.examScore.score'])
  assert.throws(()=>confirmedMrsComplex(cfg,bad),/UNSUPPORTED/);
 cfg.item.childrenItemList[0].childrenItemList[0].activeStatus='INACTIVE';
 assert.throws(()=>confirmedMrsComplex(cfg,path+'softwareCategoryCodeSn'),/UNSUPPORTED/);
});
test('연월/연월일을 분리하고 날짜·정밀도·선택 코드 변경을 거절한다',()=>{
  const daily=structuredClone(config);daily.item.childrenItemList[0].childrenItemList[1].dateQuestion.questionDateFormat='YEAR_MONTH_DAY';
  assert.deepEqual(mrsComplexCatalog(daily)[0].fields.filter(s=>s.part!==null).map(s=>s.mode),['day','day']);
  daily.item.childrenItemList[0].childrenItemList[1].dateQuestion.questionDateFormat='YEAR';assert.throws(()=>mrsComplexCatalog(daily));
  const duplicate=structuredClone(config);duplicate.item.childrenItemList[0].childrenItemList[1].dateQuestion.contentList[1].sortOrder=0;assert.throws(()=>mrsComplexCatalog(duplicate));
  assert.equal(mrsCanonicalDate('2024-02','month'),'2024-02-01T09:00');
  assert.equal(mrsCanonicalDate('2024-02','month',1),'2024-02-29T09:00');
  assert.equal(mrsCanonicalDate('2023-02','month',1),'2023-02-28T09:00');
  assert.equal(mrsComplexStored('2024-02-29T09:00',{mode:'month',part:1}),'2024-02');
  assert.equal(mrsComplexStored('2024-02-29',{mode:'month',part:1}),'2024-02');
  assert.throws(()=>mrsComplexStored('2024-02-29T08:00',{mode:'month',part:1}));
  assert.throws(()=>mrsComplexStored('2024-02-01T09:00',{mode:'month',part:1}));
  assert.equal(mrsCanonicalDate('2024-02-29','day'),'2024-02-29T09:00');
  for(const v of ['2023-02-29','2024-02','2024-01-00'])assert.throws(()=>mrsCanonicalDate(v,'day'));
  assert.throws(()=>mrsCanonicalDate('2024-01-01','month'));
  assert.throws(()=>mrsComplexStored('2024-02-02T09:00',{mode:'month'}));
  assert.throws(()=>mrsComplexStored({code:'0',name:'검색어'},{mode:'school'}));
  assert.throws(()=>mrsComplexStored({code:'1',name:'A',collegeName:'B'},{mode:'school'}));
});

test('고등학교 계열과 대학원 전공 성적은 활성 공개 항목·선택 코드로만 연결한다',()=>{
 const select=(itemSn,title)=>({itemSn,title,activeStatus:'ACTIVE',questionType:'SINGLE_SELECT',singleSelectQuestion:{questionSelectType:'DROP_DOWN',placeholder:title,
  contentList:[{activeStatus:'ACTIVE',label:'시험 선택',value:'01'}]}});
 const number=(itemSn,title)=>({itemSn,title,activeStatus:'ACTIVE',questionType:'NUMBER',numberQuestion:{placeholder:title}});
 const cfg={item:{childrenItemList:[{itemSn:140,sn:80,title:'고등학교',activeStatus:'ACTIVE',childrenItemList:[select(1035,'계열')]},
  {itemSn:142,sn:81,title:'대학원',activeStatus:'ACTIVE',childrenItemList:[number(120006,'평점'),select(120007,'만점기준'),number(120008,'석차'),number(120009,'전체인원')]}]}};
 const [school,graduate]=mrsComplexCatalog(cfg);
 assert.equal(school.fields[0].path,'highSchoolAcademy.highschoolCategoryCode');assert.equal(mrsComplexStored('01',school.fields[0]),'시험 선택');
 assert.deepEqual(graduate.majorFields.map(f=>f.path),['majorGrade.score','majorGrade.perfectScore','rankingAndHeadCount.ranking','rankingAndHeadCount.headcount']);
 assert.throws(()=>mrsComplexStored('02',graduate.majorFields[1]),/NOT_READY/);
 cfg.item.childrenItemList[1].childrenItemList[2].activeStatus='INACTIVE';
 assert.equal(mrsComplexCatalog(cfg)[1].majorFields.some(f=>f.path==='rankingAndHeadCount.ranking'),false);
});
test('반복 학력 저장은 모든 승인 날짜·학교 코드·행 순서와 비대상 첨부를 보존한다',()=>{
  const specs=mrsComplexCatalog(config)[0].fields;
  const before={config,principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'합성'}}},answer:{recruitNoticeSn:7,stepResumeItemAnswerDto:{collegeGroupAnswers:[],file:{uid:'keep'}}}};
  const payload=structuredClone(before.answer),targets=new Map(),receipts=[];
  payload.stepResumeItemAnswerDto.collegeGroupAnswers=[0,1].map(i=>({academy:{academyCodeName:{code:String(i+1),name:'합성학교 '+i}},enrollmentPeriod:{startDate:'2020-03-01T09:00',endDate:'2024-02-29T09:00'}}));
  for(let i=0;i<2;i++) for(const spec of specs){
    const name=`collegeGroupAnswers.${i}.${spec.path}`,ref='mc_'+mrsHash(name).slice(0,24);
    const value=spec.mode==='school'?'합성학교 '+i:spec.part===0?'2020-03':'2024-02';
    targets.set(ref,{mrsComplex:spec,meta:{platformBinding:{platform:'mrs2',name,minLength:null}},field:{kind:'TEXT',label:name,maxLength:null},state:{value}});
    receipts.push({fieldRef:ref,sha256:mrsHash(value),inputVerified:true,persisted:false,submissionAuthorized:false});
  }
  const args={target:mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/7?step=2'),before,snapshot:{targets},receipts};
  const plan=buildMrsDraftPlan({...args,body:Buffer.from(JSON.stringify(payload))});
  assert.equal(plan.questions.length,6);assert.equal(plan.before.formSha256,plan.after.formSha256);
  const read=()=>mrsDraftManifest({...before,answer:payload},args.target,plan.private.fields,plan.private.assignedRows);
  assert.deepEqual(read(),plan.after);
  payload.stepResumeItemAnswerDto.collegeGroupAnswers.forEach((row,i)=>{
    row.academyActivitySn=100+i;row.enrollmentPeriod.startDate='2020-03-01';row.enrollmentPeriod.endDate='2024-02-29';
  });
  assert.deepEqual(read(),plan.after);
  payload.stepResumeItemAnswerDto.collegeGroupAnswers[0].academyActivitySn='invalid';assert.throws(read,/SERVER_ID/);
  payload.stepResumeItemAnswerDto.collegeGroupAnswers[0].academyActivitySn=100;
  payload.stepResumeItemAnswerDto.collegeGroupAnswers[0].academy.academyCodeName.code='999';assert.throws(read,/SEARCH_SELECTION/);
  payload.stepResumeItemAnswerDto.collegeGroupAnswers[0].academy.academyCodeName.code='1';
  payload.stepResumeItemAnswerDto.collegeGroupAnswers.reverse();assert.throws(read,/SEARCH_SELECTION/);payload.stepResumeItemAnswerDto.collegeGroupAnswers.reverse();
  payload.stepResumeItemAnswerDto.file.uid='changed';assert.throws(()=>buildMrsDraftPlan({...args,body:Buffer.from(JSON.stringify(payload))}),/UNAPPROVED/);
});
test('검색어는 완료 값이 아니며 승인한 결과 선택·날짜 입력 뒤 DOM에서 다시 읽는다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();
    await page.setContent(`<section id="row"><div id="school"><span aria-hidden="true">학교정보</span><div><p>학교정보</p></div><div id="selection"><input placeholder="학교 검색"><div id="dropdown-body"><button type="button">합성학교</button></div></div></div><div id="date"><span aria-hidden="true">재학기간</span><div><p>재학기간</p></div><input placeholder="입학일"></div></section>`);
    await page.evaluate(()=>document.querySelector('button').onclick=()=>document.querySelector('#selection').innerHTML='<div><p>합성학교</p><svg></svg></div>');
    const row=await page.$('#row'),box=await page.$('#school');
    const spec=mrsComplexCatalog(config)[0].fields[0],target={row,handle:box,mrsComplex:spec};
    await page.locator('input').first().fill('합성학교');assert.equal((await readMrsComplex(target)).value,'');
    await applyMrsComplex(page,target,'합성학교',async()=>{});assert.equal((await readMrsComplex(target)).value,'합성학교');
    const date={row,handle:await page.$('#date'),mrsComplex:mrsComplexCatalog(config)[0].fields[1]};
    await applyMrsComplex(page,date,'2020-03',async()=>{});assert.equal(await page.getByPlaceholder('입학일').inputValue(),'2020.03');assert.equal((await readMrsComplex(date)).value,'2020-03');
    await page.getByPlaceholder('입학일').fill('2021.01');assert.equal((await readMrsComplex(date)).value,'2021-01');
    await page.locator('#date').evaluate(e=>e.remove());await assert.rejects(()=>readMrsComplex(date),/FIELD_CHANGED/);
  }finally{await browser.close();}
});

test('반복 경력은 새 행 번호·파생 플래그만 구별하고 기존 ID·중복·일자 변경을 탐지한다',()=>{
  const cfg={item:{childrenItemList:[{itemSn:153,sn:500,title:'직장경력',activeStatus:'ACTIVE',childrenItemList:[
    {itemSn:1117,title:'회사명',questionType:'SEARCH',activeStatus:'ACTIVE',searchQuestion:{placeholder:'회사 검색',directInputStatus:'ACTIVE'}},
    {itemSn:110805,title:'근무기간',questionType:'DATE',activeStatus:'ACTIVE',dateQuestion:{questionDateType:'PERIOD',questionDateFormat:'YEAR_MONTH_DAY',contentList:[{sortOrder:0,placeholder:'입사일'},{sortOrder:1,placeholder:'퇴사일'}]}},
  ]}]}};
  const before={config:cfg,principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'합성'}}},answer:{recruitNoticeSn:7,stepResumeItemAnswerDto:{careerGroupAnswers:[],other:{value:'keep'}}}};
  const payload=structuredClone(before.answer),targets=new Map(),receipts=[];
  const specs=mrsComplexCatalog(cfg)[0].fields;
  payload.stepResumeItemAnswerDto.careerGroupAnswers=[0,1].map(i=>({company:{code:'0',name:'합성회사 '+i},workingPeriodAnswer:{workingPeriod:{startDate:'2024-03-15T09:00',endDate:'2025-02-28T09:00'}}}));
  for(let i=0;i<2;i++)for(const spec of specs){
    const name=`careerGroupAnswers.${i}.${spec.path}`,ref='mc_'+mrsHash(name).slice(0,24),value=spec.mode==='company'?'합성회사 '+i:spec.part===0?'2024-03-15':'2025-02-28';
    targets.set(ref,{mrsComplex:spec,meta:{platformBinding:{platform:'mrs2',name,minLength:null}},field:{kind:'TEXT',label:name,maxLength:null},state:{value}});
    receipts.push({fieldRef:ref,sha256:mrsHash(value),inputVerified:true,persisted:false,submissionAuthorized:false});
  }
  const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/7?step=2');
  const plan=buildMrsDraftPlan({target,before,snapshot:{targets},receipts,body:Buffer.from(JSON.stringify(payload))});
  payload.stepResumeItemAnswerDto.careerGroupAnswers.forEach((r,i)=>{r.careerActivitySn=200+i;r.isEmptyAnswer=false;r.workingPeriodAnswer.workingPeriod={startDate:'2024-03-15',endDate:'2025-02-28'};});
  const read=(assigned=plan.private.assignedRows)=>mrsDraftManifest({...before,answer:payload},target,plan.private.fields,assigned);
  assert.deepEqual(read(),plan.after);
  payload.stepResumeItemAnswerDto.careerGroupAnswers[0].isEmptyAnswer=true;assert.notDeepEqual(read(),plan.after);
  payload.stepResumeItemAnswerDto.careerGroupAnswers[0].isEmptyAnswer=false;
  const existing=read([]);payload.stepResumeItemAnswerDto.careerGroupAnswers[0].careerActivitySn=999;assert.notDeepEqual(read([]),existing);
  payload.stepResumeItemAnswerDto.careerGroupAnswers.push(structuredClone(payload.stepResumeItemAnswerDto.careerGroupAnswers[0]));assert.notDeepEqual(read(),plan.after);
  payload.stepResumeItemAnswerDto.careerGroupAnswers.pop();
  payload.stepResumeItemAnswerDto.careerGroupAnswers[0].workingPeriodAnswer.workingPeriod.endDate='2025-02-27';assert.notDeepEqual(read(),plan.after);
});

test('반복 추가로 기존 제목에도 번호가 생기는 양식을 인식하고 잘못된 순서는 거절한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    await page.setContent('<section id="rows"><div><div><p mandatorytype="OPTION">- 대학교</p></div></div></section>');
    const box=await page.$('#rows');
    let list=await box.evaluateHandle(mrsRowElements,'대학교');assert.equal(await list.evaluate(r=>r.length),1);await list.dispose();
    await page.evaluate(()=>{document.querySelector('p').textContent='- 대학교 1';document.querySelector('#rows').insertAdjacentHTML('beforeend','<div><div><p mandatorytype="OPTION">- 대학교 2</p></div></div>');});
    list=await box.evaluateHandle(mrsRowElements,'대학교');assert.equal(await list.evaluate(r=>r.length),2);await list.dispose();
    await page.locator('p').last().evaluate(e=>e.textContent='- 대학교 1');
    list=await box.evaluateHandle(mrsRowElements,'대학교');assert.equal(await list.evaluate(r=>r.length),0);await list.dispose();
  }finally{await browser.close();}
});
test('사이트가 소수 0을 붙여 돌려준 정수 점수는 같은 값으로 읽고 다른 소수는 바꾸지 않는다',()=>{
  const spec={mode:'number'};
  assert.equal(mrsComplexStored('450.0',spec),'450');assert.equal(mrsComplexStored('600.00',spec),'600');
  assert.equal(mrsComplexStored(450,spec),'450');assert.equal(mrsComplexStored('3.5',spec),'3.5');assert.equal(mrsComplexStored('3.05',spec),'3.05');
  assert.equal(mrsComplexStored('0.0',spec),'0');assert.throws(()=>mrsComplexStored('450.',spec),/PC_DRAFT_INPUT_NOT_READY/);
});
test('숫자 칸이 세 자리 쉼표로 바꿔 보여 준 값은 같은 수로 읽고 자리 구분이 틀린 표기는 그대로 둔다',()=>{
  const box=value=>({isConnected:true,checkVisibility:()=>true,querySelectorAll:()=>[{name:'education.0.time',value,disabled:false,readOnly:false}]});
  const spec={mode:'number',path:'time'};
  assert.equal(mrsDomValue(box('1,600'),spec),'1600');assert.equal(mrsDomValue(box('1,234,567.5'),spec),'1234567.5');
  assert.equal(mrsDomValue(box('1600'),spec),'1600');assert.equal(mrsDomValue(box('16,00'),spec),'16,00');assert.equal(mrsDomValue(box('0,600'),spec),'0,600');
});
