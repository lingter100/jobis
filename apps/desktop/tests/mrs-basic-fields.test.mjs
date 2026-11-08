import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mrsBasicCatalog,mrsBasicStored,mrsBasicProjection} from '../src/mrs-basic-fields.mjs';
test('저장 이후 빈 코드/이름은 미선택이며 부분 코드·알 수 없는 값은 거절한다',()=>{
 const spec={mode:'code_name',options:[{label:'부모',value:'P'}]};
 for(const code of [null,''])for(const name of [null,''])assert.equal(mrsBasicStored({code,name},spec),'');
 assert.equal(mrsBasicStored({code:'P',name:'부모'},spec),'부모');
 assert.throws(()=>mrsBasicStored({code:null,name:'부모'},spec),/INPUT_NOT_READY/);
 assert.throws(()=>mrsBasicStored({code:'other',name:''},spec),/INPUT_NOT_READY/);
 assert.throws(()=>mrsBasicStored({code:null,name:null,extra:true},spec),/INPUT_NOT_READY/);
});

test('숫자 선택 코드는 사이트의 정수와 정수 문자열만 같은 공개 선택지로 읽는다',()=>{
 const spec={mode:'number_code',options:[{label:'공식 홈페이지',value:'31'}]};
 assert.equal(mrsBasicStored(31,spec),'공식 홈페이지');assert.equal(mrsBasicStored('31',spec),'공식 홈페이지');
 for(const value of ['031','31.0',' 31','31e0','32',32,'9007199254740993'])assert.throws(()=>mrsBasicStored(value,spec),/INPUT_NOT_READY/);
});
test('참거짓 선택은 실제 불리언과 정확한 문자열만 공개 라벨로 대조한다',()=>{
 const spec={mode:'boolean',options:[{label:'대상',value:'true'},{label:'비대상',value:'false'}]};
 for(const value of [true,'true'])assert.equal(mrsBasicStored(value,spec),'대상');
 for(const value of [false,'false'])assert.equal(mrsBasicStored(value,spec),'비대상');
 for(const value of [0,1,'False','TRUE',' false','false ','0','1',{}])assert.throws(()=>mrsBasicStored(value,spec),/INPUT_NOT_READY/);
});
import {buildMrsDraftPlan,mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {mrsTarget,mrsHash} from '../src/mrs-transfer.mjs';
import {mrsReadbackFields} from '../src/mrs-readback.mjs';

function item(itemSn,title,questionType,extra={}){return {itemSn,title,questionType,sn:itemSn+50,activeStatus:'ACTIVE',...extra};}
function fixture(){
 const config={item:{childrenItemList:[
  item(103,'생년월일','DATE',{dateQuestion:{questionDateType:'SINGLE',questionDateFormat:'YEAR_MONTH_DAY',contentList:[{sortOrder:0,placeholder:'YYYY.MM.DD'}]}}),
  item(102,'성별','SINGLE_SELECT',{singleSelectQuestion:{questionSelectType:'RADIO',contentList:[{label:'남',value:'M',activeStatus:'ACTIVE'},{label:'여',value:'F',activeStatus:'ACTIVE'}]}}),
  item(107,'희망연봉','NUMBER',{numberQuestion:{unitName:'만원'}}),
  item(1026,'복무기간','DATE',{dateQuestion:{questionDateType:'PERIOD',questionDateFormat:'YEAR_MONTH',contentList:[{sortOrder:0,placeholder:'입대일'},{sortOrder:1,placeholder:'제대일'}]}}),
 ]}};
 const dto={basicInfoGroupAnswers:{name:'synthetic',email:'synthetic@example.invalid',birthday:null,gender:null},employmentInformationGroupAnswers:{hopeSalaryAnswer:{hopeSalary:null}}};
 const before={config,answer:{recruitNoticeSn:12,stepResumeItemAnswerDto:dto},principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:structuredClone(dto.basicInfoGroupAnswers)}}};
 const specs=mrsBasicCatalog(config).slice(0,3),values=['2000-02-29','남','3500'];
 const snapshot={targets:new Map(specs.map((spec,i)=>['f'+i,{field:{kind:'TEXT',label:spec.label,maxLength:null},meta:{platformBinding:{platform:'mrs2',name:spec.name}},mrsBasic:spec,state:{value:values[i]}}]))};
 const receipts=values.map((value,i)=>({fieldRef:'f'+i,sha256:mrsHash(value),inputVerified:true,persisted:false,submissionAuthorized:false}));
 const payload=structuredClone(before.answer);Object.assign(payload.stepResumeItemAnswerDto.basicInfoGroupAnswers,{birthday:'2000-02-29T09:00',gender:'M'});payload.stepResumeItemAnswerDto.employmentInformationGroupAnswers.hopeSalaryAnswer.hopeSalary=3500;
 return {target:mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1'),before,snapshot,receipts,payload,proofFor:()=>null};
}
const build=f=>buildMrsDraftPlan({...f,body:Buffer.from(JSON.stringify(f.payload))});

test('서버가 채운 연락처 관계 표시명만 정규화하고 다른 문구·신원은 계속 검출한다',()=>{
 const f=fixture(),basic={mode:'code_name',options:[{label:'부모',value:'05'}]},field={key:'relationship',kind:'TEXT',basic,
  path:['basicInfoGroupAnswers','emergencyContact','emergencyPhoneNumberRelationshipCodeName']};
 const expected=structuredClone(f.before);
 expected.answer.stepResumeItemAnswerDto.basicInfoGroupAnswers.emergencyContact={emergencyPhoneNumberRelationshipCodeName:{code:'05',name:null},resumeContactComment:null};
 expected.principal=structuredClone(expected.answer);
 const actual=structuredClone(expected);
 for(const state of [actual.answer,actual.principal])state.stepResumeItemAnswerDto.basicInfoGroupAnswers.emergencyContact.resumeContactComment='부모';
 const manifest=x=>mrsDraftManifest(x,f.target,[field]);
 assert.deepEqual(manifest(actual),manifest(expected));
 actual.answer.stepResumeItemAnswerDto.basicInfoGroupAnswers.emergencyContact.resumeContactComment='다른 관계';
 assert.notEqual(manifest(actual).formSha256,manifest(expected).formSha256);
 actual.principal.stepResumeItemAnswerDto.basicInfoGroupAnswers.email='changed@example.invalid';
 assert.notEqual(manifest(actual).principalSha256,manifest(expected).principalSha256);
 assert.equal(expected.answer.stepResumeItemAnswerDto.basicInfoGroupAnswers.emergencyContact.resumeContactComment,null);
});
test('기본정보 날짜·선택·숫자의 승인 원문을 실제 저장값과 대조하고 새 조회에도 기존 신원을 보존한다',()=>{
 const f=fixture(),plan=build(f);assert.equal(plan.questions.length,3);assert.equal(plan.before.formSha256,plan.after.formSha256);
 const current={...f.before,answer:structuredClone(f.payload),principal:structuredClone(f.payload)};current.answer.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday='2000-02-29';
 const fields=mrsReadbackFields(current,f.target,plan,{after:plan.after});assert.equal(fields.length,3);
 assert.deepEqual(mrsDraftManifest(current,f.target,fields),plan.after);
 current.principal.stepResumeItemAnswerDto.basicInfoGroupAnswers.email='other@example.invalid';assert.notEqual(mrsDraftManifest(current,f.target,fields).principalSha256,plan.after.principalSha256);
 f.payload.stepResumeItemAnswerDto.basicInfoGroupAnswers.name='changed';assert.throws(()=>build(f),/UNAPPROVED_CHANGE/);
});
test('날짜 시각·성별 코드·연봉을 바꾸거나 승인 원문에 없는 숫자 표현을 넣으면 저장하지 않는다',()=>{
 for(const mutate of [f=>f.payload.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday='2000-02-29T00:00',f=>f.payload.stepResumeItemAnswerDto.basicInfoGroupAnswers.gender='F',f=>f.payload.stepResumeItemAnswerDto.employmentInformationGroupAnswers.hopeSalaryAnswer.hopeSalary=3501]){const f=fixture();mutate(f);assert.throws(()=>build(f),/INPUT_NOT_READY/);}
 const f=fixture();f.before.config.item.childrenItemList[2].numberQuestion.unitName='원';assert.throws(()=>build(f),/SCHEMA_CHANGED/);
});
test('연월 양식은 승인 날짜의 연월만 투영하고 일자 보존으로 승격하지 않는다',()=>{
 const spec=mrsBasicCatalog(fixture().before.config).find(x=>x.name.endsWith('startDate'));
 assert.equal(mrsBasicProjection('2020-02-29',spec),'2020-02');assert.throws(()=>mrsBasicProjection('2021-02-29',spec),/DATE_INVALID/);
 assert.equal(mrsBasicStored('2020-02-01T09:00',spec),'2020-02');assert.throws(()=>mrsBasicStored('2020-02-29T09:00',spec),/INPUT_NOT_READY/);
});
test('중복 설정·유효하지 않은 선택값은 거절하고 일반 문자열을 자르지 않는다',()=>{
 const f=fixture();f.before.config.item.childrenItemList.push(structuredClone(f.before.config.item.childrenItemList[1]));assert.throws(()=>mrsBasicCatalog(f.before.config),/SCHEMA_CHANGED/);
 const gender=mrsBasicCatalog(fixture().before.config).find(x=>x.mode==='radio');assert.throws(()=>mrsBasicStored('other',gender),/INPUT_NOT_READY/);
 assert.equal(mrsBasicProjection(' raw\ntext ',{mode:'text'}),' raw\ntext ');
});
