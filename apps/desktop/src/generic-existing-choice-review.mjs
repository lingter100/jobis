import {GENERIC_RISK} from './generic-action-policy.mjs';
const REVIEW_VERSION='bound-record-v2';
const pending=field=>['existing_unverified','ambiguous'].includes(field.status);

const eligible=e=>(e.role==='radio'||e.type==='radio')&&e.checked===true&&e.valuePresent===true&&!e.disabled&&
 !GENERIC_RISK.test(e.name+' '+(e.context??''));

/** 기본 선택을 맞다고 가정하지 않는다. 모델과 원본 해결기로 대조하며 이미 같은 값이면 실행기는 쓰지 않는다. */
export function genericExistingChoiceReview({action,observation,currentFields=[],attempts=[],remainingSteps}){
 if(!['needs_user_input','done'].includes(action)||remainingSteps<1||attempts.length>=64||
  attempts.filter(a=>a.reviewVersion===REVIEW_VERSION).length>=32||observation.unreadReasons?.length)return null;
 for(const field of currentFields){
  const e=observation.elements.find(e=>e.ref===field.elementRef);
  if(!pending(field)||!e||!eligible(e)||
   attempts.some(a=>a.fieldKey===field.fieldKey&&a.stateSha256===e.stateSha256&&a.reviewVersion===REVIEW_VERSION))continue;
  return {reviewVersion:REVIEW_VERSION,fieldKey:field.fieldKey,stateSha256:e.stateSha256,pageRevision:observation.pageRevision,
   feedback:JSON.stringify({event:'validation_feedback',result:'existing_choice_requires_comparison',ref:e.ref,write_dispatched:false,
    instruction:'This selected option has not been compared with approved originals. Review its field and approved profile metadata. A check action only proceeds through exact source comparison; an identical value is read back without clicking. Do not assume a site default is correct, change another option, save, or claim form completion. Return needs_user_input if no matching original is available.'})};
 }
 return null;
}

export function genericExistingChoiceFocus(observation,focus,currentFields=[]){
 if(!focus||focus.pageRevision!==observation.pageRevision)return observation;
 const field=currentFields.find(f=>f.fieldKey===focus.fieldKey&&pending(f));
 const e=observation.elements.find(e=>e.ref===field?.elementRef&&eligible(e)&&e.stateSha256===focus.stateSha256);
 return e?{...observation,elements:[e]}:observation;
}
