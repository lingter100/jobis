import {GENERIC_RISK} from './generic-action-policy.mjs';

/** 양식에 도달하기 전 중단 제안만 한 번 재판단한다. 클릭이나 값은 대신 결정하지 않는다. */
export function genericEntryReconsideration({action,observation,observedFields,receipts,attempts,remainingSteps}){
 if(!['needs_user_input','done'].includes(action)||observedFields!==0||attempts>=1||remainingSteps<1||
   observation.unreadReasons?.length||receipts.some(row=>row.materialRef||row.saveRequested))return null;
 const entries=observation.elements.filter(e=>!e.disabled&&!e.readonly&&e.type!=='submit'&&
  (['a','button'].includes(e.tag)||e.role==='link'||e.role==='button')&&
  /^(?:지원하기|지원서\s*(?:작성|수정)|Apply(?: now)?|Start application|Edit application)(?:\s*\([^)]*\))?$/i.test(e.name.trim())&&
  !GENERIC_RISK.test(e.name+' '+(e.context??'')));
 if(!entries.length||entries.length>4)return null;
 return JSON.stringify({event:'validation_feedback',result:'application_form_not_reached',write_dispatched:false,
  observed_entry_refs:entries.map(e=>e.ref),
  instruction:'The application form has not been reached yet. Reconsider the observed entry controls using the task goal. Opening an application form is distinct from final submission. Choose only from the current observation; do not invent a target. If login, consent, missing information or ambiguity genuinely requires the user, return needs_user_input. No action is authorized by this feedback.'});
}
