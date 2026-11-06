import {test} from 'node:test';import assert from 'node:assert/strict';
import {fairyTarget,fairyBinding,fairyHash} from '../src/fairy-form.mjs';
import {fairyDraftManifest} from '../src/fairy-draft-state.mjs';
import {fairyReadbackFields,fairyNextUrl} from '../src/fairy-readback.mjs';
const fixture=()=>{
 const group={id:7,formId:'career_7',code:'career',title:'직장경력',desc:'합성',limitAppendCount:3,sections:[
  {id:1,title:'근무부서',formType:'textField',value:'원본 그대로'},
  {id:2,title:'경력증명서',formType:'file',value:[{id:3,filename:'mock.pdf',filepath:'synthetic/mock.pdf',filesize:12}]}]};
 const form={isSubmitted:false,pages:[{page_idx:2},{page_idx:3}],forms:[{code:'career',subCtgs:[group]}],values:{career_7:[structuredClone(group)]}};
 const state={form,principalSha256:'a'.repeat(64)},target=fairyTarget('https://kimm.fairy.im/application/application-forms/9?page=2');
 const fields=[0,1].map(i=>{const name=`career_7.0.sections.${i}.value`;return {key:'fairy-'+fairyHash(name).slice(0,24),binding:fairyBinding(form,name),kind:i?'FILE_REFERENCE':'TEXT'};});
 const preparation={adapterId:'fairy-step.v1',sectorId:'3',questions:fields.map(f=>({key:f.key,label:f.binding.label,...(f.kind==='FILE_REFERENCE'?{kind:f.kind,purpose:'EMPLOYMENT_PROOF'}:{minLength:null,maxLength:null})}))};
 return {state,target,fields,preparation,approval:{after:fairyDraftManifest(state,target,fields)}};
};
test('완료 텍스트와 첨부를 현재 정의에서 읽고 삭제·교체 결과를 원래 승인과 구분한다',()=>{
 const s=fixture(),read=()=>fairyDraftManifest(s.state,s.target,fairyReadbackFields(s.state,s.target,s.preparation,s.approval));
 assert.deepEqual(read(),s.approval.after);
 s.state.form.values.career_7[0].sections[1].value=[];assert.notDeepEqual(read().fields,s.approval.after.fields);
 s.state.form.values.career_7[0].sections[0].value='변경된 원문';assert.notDeepEqual(read().fields,s.approval.after.fields);
 s.state.form.values.career_7=[];assert.throws(read,/UNSUPPORTED/);
});
test('다른 항목·단계·자료 분류·한계 변경은 재조회 성공으로 취급하지 않는다',()=>{
 for(const change of [s=>s.preparation.sectorId='4',s=>s.preparation.questions[1].purpose='RESUME',s=>s.preparation.questions[0].label='다른 칸',s=>s.state.form.forms[0].subCtgs[0].sections[0].rules={maxLength:{value:1}},s=>s.approval.after.fields.push(s.approval.after.fields[0])]){
  const s=fixture();change(s);assert.throws(()=>fairyReadbackFields(s.state,s.target,s.preparation,s.approval),/UNSUPPORTED/);
 }
});
test('현재 서버 단계 목록에 있는 바로 다음 작성 단계만 반환하고 마지막·중복을 구분한다',()=>{
 const s=fixture();assert.equal(fairyNextUrl(s.state.form,s.target),'https://kimm.fairy.im/application/application-forms/9?page=3');
 s.state.form.pages=[{page_idx:2},{page_idx:4}];assert.equal(fairyNextUrl(s.state.form,s.target),null);
 s.state.form.pages=[{page_idx:2},{page_idx:2}];assert.throws(()=>fairyNextUrl(s.state.form,s.target));
 s.state.form.pages=[{page_idx:2}];s.state.form.isSubmitted=true;assert.throws(()=>fairyNextUrl(s.state.form,s.target));
});
