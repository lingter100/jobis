import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMrsJournalCheckpoint} from '../src/mrs-journal-checkpoint.mjs';
import {mrsBasicCatalog} from '../src/mrs-basic-fields.mjs';
import {mrsTarget,mrsHash} from '../src/mrs-transfer.mjs';

function fixture(){
 const config={item:{childrenItemList:[{itemSn:1025,sn:10,title:'병역구분',activeStatus:'ACTIVE',questionType:'SINGLE_SELECT',
  singleSelectQuestion:{questionSelectType:'TAB',contentList:[{label:'군필',value:'01',activeStatus:'ACTIVE'},{label:'비대상',value:'00',activeStatus:'ACTIVE'}]}},
  {itemSn:1026,sn:11,title:'복무기간',activeStatus:'ACTIVE',questionType:'DATE',dateQuestion:{questionDateType:'PERIOD',questionDateFormat:'YEAR_MONTH',contentList:[{sortOrder:0,placeholder:'입대일'},{sortOrder:1,placeholder:'제대일'}]}}]}};
 const answer={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'preserved',email:'synthetic@example.invalid'},
  militaryGroupAnswers:{militaryItemAnswer:{militaryTypeCode:null,militaryPeriod:{startDate:null,endDate:null}}}}};
 const current={config,answer,principal:structuredClone(answer)},journal={schema:'generic-action-job.v1',ownerId:'owner',deviceId:'device',phase:'needs_review',actions:{},receipts:[],acknowledgedOperations:[],
  protocol:{adapter:'mrs-step.v1',target:mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1'),before:structuredClone(current),fields:{},uploads:{}}};
 const currentMaterials=[];
 for(const [i,basic] of mrsBasicCatalog(config).entries()){
  const text=basic.mode==='tab'?'군필':basic.part===0?'2020-03-12':'2022-02-18',materialRef='p'+i,sourceSha256=mrsHash(text),operationId='op'+i;
  const receipt={operationId,action:basic.mode==='tab'?'click':'fill',materialRef,sourceSha256,verified:true,submissionAuthorized:false,status:'input_verified',network:{writeRequests:0}};
  journal.actions[operationId]={status:'completed',receipt};journal.receipts.push(receipt);journal.acknowledgedOperations.push(operationId);
  journal.protocol.fields[basic.name]={binding:{name:basic.name,basic},operationId,materialRef,sourceSha256,text};
  currentMaterials.push({kind:'profile',materialRef,sha256:sourceSha256,text});
 }
 return{journal,current,currentMaterials,ownerId:'owner',deviceId:'device'};
}
test('창 종료 뒤 ACK 기본정보를 원문과 대조해 준비하고 화면 입력·저장은 실행하지 않는다',()=>{
 const f=fixture(),before=structuredClone(f),plan=buildMrsJournalCheckpoint(f),value=JSON.parse(plan.private.body).stepResumeItemAnswerDto;
 assert.equal(plan.after.fields.length,3);assert.equal(value.militaryGroupAnswers.militaryItemAnswer.militaryTypeCode,'01');
 assert.deepEqual(value.militaryGroupAnswers.militaryItemAnswer.militaryPeriod,{startDate:'2020-03-01T09:00',endDate:'2022-02-28T09:00'});
 assert.deepEqual(value.basicInfoGroupAnswers,f.current.answer.stepResumeItemAnswerDto.basicInfoGroupAnswers);assert.deepEqual(f,before);
});
test('다른 계정·변경 원본·ACK 누락·저장 불확실·기존 값은 복구하지 않는다',()=>{
 const mutations=[f=>f.ownerId='other',f=>f.currentMaterials[0].sha256='0'.repeat(64),f=>f.journal.acknowledgedOperations.pop(),
  f=>f.journal.protocol.unverifiedDraft={},f=>f.journal.receipts[0].network.writeRequests=1,
  f=>f.current.answer.stepResumeItemAnswerDto.basicInfoGroupAnswers.name='changed',
  f=>{f.current.answer.stepResumeItemAnswerDto.militaryGroupAnswers.militaryItemAnswer.militaryTypeCode='00';f.journal.protocol.before=structuredClone(f.current);},
  f=>f.journal.actions.op0.status='reserved',f=>Object.values(f.journal.protocol.fields)[0].text='비대상',
  f=>f.currentMaterials[0].text='다른 원문'];
 for(const mutate of mutations){const f=fixture();mutate(f);assert.throws(()=>buildMrsJournalCheckpoint(f),/PC_MRS_JOURNAL_/);}
});
