import { GENERIC_RISK } from './generic-action-policy.mjs';

/** 검증된 빈칸만 알린다. 다음 행동·자료·값을 정답으로 제공하지 않는다. */
export function genericSaveRecoveryFeedback({completion,observation,attempts,remainingSteps,currentFields=[]}) {
  if(attempts>=2||remainingSteps<1||!completion?.blocked||observation.unreadReasons.length||
    completion.mismatchedApproved.length||completion.pendingUploads.length)return null;
  const coverage=completion.coverage;
  if(coverage&&(coverage.overflow||coverage.ambiguousFields||coverage.existingUnverifiedFields||
    coverage.items.some(row=>row.status==='unavailable'&&row.required)))return null;
  const reasons=new Map();let priorUnprocessed=0;
  if(coverage?.unprocessedFields){
    const remaining=coverage.items.filter(row=>row.status==='unprocessed'),current=new Map(currentFields.map(row=>[row.fieldKey,row]));
    if(remaining.length!==coverage.unprocessedFields)return null;
    for(const row of remaining){
      if(!current.has(row.fieldKey)){priorUnprocessed++;continue;}
      const element=observation.elements.find(item=>item.ref===current.get(row.fieldKey).elementRef);
      if(!element||GENERIC_RISK.test(element.name+' '+element.context))return null;
      reasons.set(element.ref,'observed_field_not_reviewed');}
  }
  for(const field of completion.missingRequired){
    const element=observation.elements.find(row=>row.ref===field.elementRef);
    if(!element||GENERIC_RISK.test(element.name+' '+element.context))return null;
    if(field.kind==='file'&&!completion.unresolvedFiles.some(row=>row.elementRef===field.elementRef&&row.approvedCandidateCount>0))return null;
    reasons.set(field.elementRef,'required_empty');
  }
  for(const field of completion.unresolvedFiles.filter(row=>row.approvedCandidateCount>0)){
    const element=observation.elements.find(row=>row.ref===field.elementRef);
    if(!element||GENERIC_RISK.test(element.name+' '+element.context))return null;
    reasons.set(field.elementRef,'approved_file_not_matched');
  }
  const remainingRecords=completion.remainingSourceRecords??[];
  if(!reasons.size&&!priorUnprocessed&&!remainingRecords.length)return null;
  const feedback={event:'validation_feedback',result:'save_blocked',write_dispatched:false,
    issues:[...reasons].map(([ref,issue])=>({ref,issue})),
    ...(priorUnprocessed?{prior_step_unprocessed:priorUnprocessed}:{}),
    ...(remainingRecords.length?{compatible_records_unconfirmed:remainingRecords.map(item=>({record:item.sourceGroupAlias,status:item.status}))}:{}),
    instruction:'Reconsider the next action from this unchanged observation. Preserve completed inputs. Do not guess missing data.'};
  // 중앙 history 한도를 넘는 진단을 조용히 잘라 전달하지 않는다.
  const text=JSON.stringify(feedback);return text.length<=2000?text:null;
}
