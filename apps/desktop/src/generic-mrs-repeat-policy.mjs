import {genericRequire} from './generic-action-policy.mjs';
import {mrsCanonicalDate,mrsComplexProjection} from './mrs-complex-fields.mjs';

/** 화면이 text input이어도 공개 양식 계약이 숫자·날짜면 실행권 전에 검증한다. */
export function mrsRejectedValueCode(spec,text){
 if(spec?.mode==='number')return typeof text==='string'&&/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(text)&&Number.isFinite(Number(text))?null:'PC_INPUT_NUMBER_INVALID';
 if(['month','day'].includes(spec?.mode)){
  try{mrsCanonicalDate(mrsComplexProjection(text,spec),spec.mode,spec.part);}
  catch(error){return error.code??error.message;}
 }
 return null;
}

export function verifyMrsMaterial(state,target,material){
 genericRequire(!mrsRejectedValueCode(target?.protocolBinding?.complex,material.text),'WEB_ACTION_MATERIAL_UNCERTAIN');
 verifyMrsMajorMaterial(state,target,material);
}

const sameParent=(a,b)=>a?.sn===b?.sn&&a?.index===b?.index;

/** 중앙 학력 카드의 단일 전공을 같은 학교의 두 전공 행에 복제하지 않는다. */
export function verifyMrsMajorMaterial(state,target,material){
 const b=target?.protocolBinding;if(b?.complex?.mode!=='major'&&!Number.isInteger(b?.complex?.majorIndex))return;
 genericRequire(!Object.values(state.fields).some(f=>(f.binding?.complex?.mode==='major'||Number.isInteger(f.binding?.complex?.majorIndex))&&
  f.binding.name!==b.name&&sameParent(f.binding.rowIdentity,b.rowIdentity)&&f.materialRef===material.materialRef),
 'WEB_ACTION_MATERIAL_UNCERTAIN');
}

/** 승인 카드에 전공 하나만 있고 그 전공이 이미 확인됐을 때 하위 추가 제어만 제외한다. */
export function exhaustedMrsMajorAdds(state,snapshot,materials,acknowledged){
 const result=[];
 for(const target of snapshot.targets.values()){
  const repeat=target.protocolBinding?.repeat;if(!repeat?.nested||repeat.count<1)continue;
  const filled=Object.values(state.fields).filter(f=>f.binding?.complex?.mode==='major'&&
   sameParent(f.binding.rowIdentity,repeat)&&acknowledged.includes(f.operationId));
  for(const field of filled){
   const selected=materials.find(m=>m.kind==='profile'&&m.materialRef===field.materialRef&&m.sha256===field.sourceSha256);
   if(!selected?.sourceRecordRef||selected.sourceFieldKey!=='major')continue;
   const majors=materials.filter(m=>m.kind==='profile'&&m.sourceRecordRef===selected.sourceRecordRef&&m.sourceFieldKey==='major');
   if(majors.length===1){result.push(target.element.ref);break;}
  }
 }
 return result;
}
