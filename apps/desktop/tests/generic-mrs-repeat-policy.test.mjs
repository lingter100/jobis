import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyMrsMajorMaterial,exhaustedMrsMajorAdds} from '../src/generic-mrs-repeat-policy.mjs';

test('이미 확인한 단일 전공만 중복 추가·매칭에서 제외하며 다른 학교와 미확인 원본은 유지한다',()=>{
 const field={binding:{name:'college.0.major.0',complex:{mode:'major'},rowIdentity:{sn:71,index:0}},
  operationId:'confirmed',materialRef:'profile:a:major',sourceSha256:'hash'};
 const state={fields:{major:field}},material={kind:'profile',materialRef:'profile:a:major',sourceRecordRef:'profile:a',sourceFieldKey:'major',sha256:'hash'};
 const targets=new Map([['one',{element:{ref:'e1'},protocolBinding:{repeat:{nested:true,count:1,sn:71,index:0}}}],
  ['other',{element:{ref:'e2'},protocolBinding:{repeat:{nested:true,count:1,sn:71,index:1}}}],
  ['parent',{element:{ref:'e3'},protocolBinding:{repeat:{count:1,sn:71}}}]]),snapshot={targets};
 assert.deepEqual(exhaustedMrsMajorAdds(state,snapshot,[material],['confirmed']),['e1']);
 assert.deepEqual(exhaustedMrsMajorAdds(state,snapshot,[material],[]),[]);
 assert.deepEqual(exhaustedMrsMajorAdds(state,snapshot,[{...material,sha256:'changed'}],['confirmed']),[]);
 assert.deepEqual(exhaustedMrsMajorAdds(state,snapshot,[material,{...material,materialRef:'profile:a:major2'}],['confirmed']),[]);
 const duplicate={protocolBinding:{...field.binding,name:'college.0.major.1'}};
 assert.throws(()=>verifyMrsMajorMaterial(state,duplicate,material),/WEB_ACTION_MATERIAL_UNCERTAIN/);
 assert.doesNotThrow(()=>verifyMrsMajorMaterial(state,{protocolBinding:field.binding},material));
 assert.doesNotThrow(()=>verifyMrsMajorMaterial(state,{protocolBinding:{...duplicate.protocolBinding,rowIdentity:{sn:71,index:1}}},material));
 assert.doesNotThrow(()=>verifyMrsMajorMaterial(state,duplicate,{...material,materialRef:'profile:b:major'}));
 const grade={...field,materialRef:'profile:a:majorGpa',binding:{...field.binding,name:'college.0.major.0.score',complex:{mode:'number',majorIndex:0}}};
 assert.throws(()=>verifyMrsMajorMaterial({fields:{grade}},{protocolBinding:{...grade.binding,name:'college.0.major.1.score',complex:{mode:'number',majorIndex:1}}},
  {materialRef:grade.materialRef}),/WEB_ACTION_MATERIAL_UNCERTAIN/);
});
