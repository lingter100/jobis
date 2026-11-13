import { GENERIC_DRAFT,GENERIC_RISK } from './generic-action-policy.mjs';

// 현재 관찰에 명시된 전진 제어만 근거로 한다. 단계 이름·회사·정답 ref를 만들지 않는다.
const forward=element=>!element.disabled&&element.type!=='submit'&&
  (['button','a'].includes(element.tag)||['button','link'].includes(element.role))&&
  /^(?:다음|다음 단계|next|continue)$/i.test(element.name.trim())&&!GENERIC_RISK.test(element.name+' '+(element.context??''));

export function genericStageReconsideration({action,chosen,observation,attempts=[],remainingSteps}){
  if(remainingSteps<1||observation.unreadReasons.length||
    !(action==='done'||action==='click'&&GENERIC_DRAFT.test(chosen?.name??''))||
    attempts.some(row=>row.pageRevision===observation.pageRevision))return null;
  const candidates=observation.elements.filter(forward);
  if(candidates.length!==1)return null;
  return JSON.stringify({event:'validation_feedback',result:'additional_form_stage_observed',write_dispatched:false,
    instruction:'The current form has an enabled forward control. Review the remaining stages before ending the whole task. Preserve saved values and files. Choose the next action from observed controls; do not repeat a save with no changes. If progress is unsafe, request user input. Do not submit.'});
}

export function genericStageObservation(observation,attempts=[]){
  if(!attempts.some(row=>row.pageRevision===observation.pageRevision)||observation.elements.filter(forward).length!==1)return observation;
  return {...observation,elements:observation.elements.filter(element=>
    !((['button','a'].includes(element.tag)||['button','link'].includes(element.role))&&GENERIC_DRAFT.test(element.name)))};
}
