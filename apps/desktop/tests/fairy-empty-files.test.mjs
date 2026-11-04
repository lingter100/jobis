import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fairyBinding,fairyHash,fairyTarget} from '../src/fairy-form.mjs';
import {buildFairyDraftPlan} from '../src/fairy-draft-state.mjs';

function plan(value,count){
 const group={id:7,formId:'certificate_7',code:'certificate',title:'자격증',desc:'합성',limitAppendCount:3,sections:[
  {id:1,title:'자격번호',formType:'textField',value:''},
  {id:2,title:'첨부파일',formType:'file',value}]};
 const form={isSubmitted:false,pages:[{page_idx:3}],forms:[{code:'certificate',subCtgs:[group]}],values:{certificate_7:[structuredClone(group)]}};
 const target=fairyTarget('https://kimm.fairy.im/application/application-forms/9?page=3'),name='certificate_7.0.sections.0.value',ref='fairy'+fairyHash(name).slice(0,24);
 const values=structuredClone(form.values);values.certificate_7[0].sections[0].value='SYNTHETIC-ONLY';
 return buildFairyDraftPlan({target,before:{form,principalSha256:'a'.repeat(64)},
  body:Buffer.from(JSON.stringify({...values,btnMode:'tempSave',fileCount:{certificate_7:[{sections:[null,{value:count}]}]}})),
  snapshot:{targets:new Map([[ref,{field:{kind:'TEXT',label:'자격번호'},fairyField:fairyBinding(form,name),state:{value:'SYNTHETIC-ONLY'}}]])},
  receipts:[{fieldRef:ref,materialRef:'profile:synthetic:number',sha256:fairyHash('SYNTHETIC-ONLY'),inputVerified:true,persisted:false,submissionAuthorized:false}]});
}

test('첨부 없는 사이트 표현은 0개일 때만 허용하고 원래 표현을 바꾸지 않는다',()=>{
 for(const empty of ['',null,[]])for(const count of [0,'0']){
  const p=plan(empty,count);assert.deepEqual(JSON.parse(p.private.body).certificate_7[0].sections[1].value,empty);
 }
});
test('실제 첨부 수 불일치와 임의 객체·문자열은 첨부 없음으로 취급하지 않는다',()=>{
 for(const [value,count] of [['',1],[null,'1'],[[],1],[[{id:1}],0],[{},0],['existing-file',0],['','00'],['',-1]])
  assert.throws(()=>plan(value,count),/PC_DRAFT_FILE_COUNT_CHANGED/);
});
