import { GENERIC_RISK,GENERIC_DRAFT,GENERIC_LEAVE_FORM } from './generic-action-policy.mjs';

/** 빈 선택 항목의 매칭 보류는 초안 보존과 구분한다. 완료 판정은 바꾸지 않는다. */
export function genericOptionalDraftReady({completion,observation,currentFields=[],deferredOptional=[],stepScoped=false}){
  const coverage=completion?.coverage;
  if(!coverage||!completion.blocked||observation.unreadReasons.length||coverage.overflow||
    coverage.unprocessedFields||coverage.existingUnverifiedFields||completion.missingRequired.length||
    completion.mismatchedApproved.length||completion.pendingUploads.length||
    completion.unresolvedFiles.some(item=>item.approvedCandidateCount>0)||completion.remainingSourceRecords?.length)return false;
  // 단계별 양식의 임시저장은 현재 단계만 저장한다. 그때는 이전 단계에서 보류한 선택 항목을 이 단계의 저장 조건에 넣지 않는다.
  const here=new Set(currentFields.map(item=>item.fieldKey)),all=coverage.items.filter(row=>row.status==='ambiguous');
  if(stepScoped&&all.some(row=>!here.has(row.fieldKey)&&(row.required||row.kind==='file')))return false;
  const ambiguous=stepScoped?all.filter(row=>here.has(row.fieldKey)):all;
  // 단계 저장에서는 현재 화면에 보류 항목이 없어도, 남은 보류가 모두 이전 단계의 선택 항목이면 저장할 수 있다.
  if(!all.length||!ambiguous.length&&!stepScoped||all.length!==coverage.ambiguousFields||
    coverage.items.some(row=>row.status==='unavailable'&&row.required))return false;
  return ambiguous.every(row=>!row.required&&row.kind!=='file'&&
    deferredOptional.some(item=>item.fieldKey===row.fieldKey&&item.reason==='WEB_ACTION_MATERIAL_UNCERTAIN'&&item.writeDispatched===false)&&
    currentFields.some(item=>item.fieldKey===row.fieldKey&&item.status==='ambiguous'&&!item.required)&&
    observation.elements.some(item=>item.ref===row.elementRef&&item.valuePresent===false&&!item.required&&!item.disabled&&
      item.type!=='file'&&!GENERIC_RISK.test((item.name??'')+' '+(item.context??''))));
}

/** 같은 화면에서 이미 거절한 저장/전진은 다음 판단의 선택지에서만 제외한다. DOM·검증기는 유지한다. */
export function genericAvailableObservation(observation,progressVersion,recoveries=[],deferredRefs=[],rejectedOptions=[],deferRequired=false){
  const blockedSave=recoveries.some(row=>row.pageRevision===observation.pageRevision&&row.progressVersion===progressVersion);
  const leavesForm=element=>(['button','a'].includes(element.tag)||['button','link'].includes(element.role))&&GENERIC_LEAVE_FORM.test(element.name??'');
  if(!blockedSave&&!deferredRefs.length&&!rejectedOptions.length&&!observation.elements.some(leavesForm))return observation;
  return {...observation,elements:observation.elements.filter(element=>
    !leavesForm(element)&&
    !(element.valuePresent===false&&(element.role==='radio'||element.type==='radio')&&
      rejectedOptions.some(row=>row.ref===element.ref&&row.stateSha256===element.stateSha256))&&
    // deferRequired: 사용자 입력 흐름이 있으면 확인 필요로 넘긴 필수 칸도 모델 후보에서 뺀다(사용자가 앱 입력창에서 채운다).
    !(deferredRefs.includes(element.ref)&&element.valuePresent===false&&(deferRequired||!element.required)&&!element.disabled)&&
    (!blockedSave||!(['button','a'].includes(element.tag)||element.role==='button')||
    !(GENERIC_DRAFT.test(element.name)||/^(?:다음|다음 단계|next|continue)$/i.test(element.name.trim()))))};
}

// 요청 검증기의 명시 navigation 이름 중 전진 제어만 사용한다. 임의 링크·뒤로 이동은 추측하지 않는다.
export function genericForwardNeedsComparison(action,element,currentFields){
  return action?.action==='click'&&/^(?:다음|다음 단계|next|continue)$/i.test(element?.name?.trim()??'')&&
    currentFields.some(row=>['existing_unverified','unprocessed'].includes(row.status));
}

/** 미처리·기존값 대조 필요만 알린다. 다음 행동·자료·값을 정답으로 제공하지 않는다. */
export function genericSaveRecoveryFeedback({completion,observation,attempts,remainingSteps,currentFields=[],currentFieldsOnly=false,deferredOptional=[]}) {
  if(attempts>=2||remainingSteps<1||!completion?.blocked||observation.unreadReasons.length||
    completion.mismatchedApproved.length||completion.pendingUploads.length)return null;
  const coverage=completion.coverage;
  const current=new Map(currentFields.map(row=>[row.fieldKey,row]));
  const reviewItems=currentFieldsOnly?coverage?.items.filter(row=>current.has(row.fieldKey)):coverage?.items;
  const ambiguous=coverage?.items.filter(row=>row.status==='ambiguous')??[];
  const safelyDeferred=row=>!row.required&&deferredOptional.some(item=>item.fieldKey===row.fieldKey&&item.cause==='SITE_DERIVED_VALUE')||
    !row.required&&deferredOptional.some(item=>item.fieldKey===row.fieldKey&&item.reason==='WEB_ACTION_MATERIAL_UNCERTAIN')&&
    currentFields.some(item=>item.fieldKey===row.fieldKey&&item.status==='ambiguous'&&!item.required)&&
    observation.elements.some(item=>item.ref===row.elementRef&&item.valuePresent===false&&!item.required&&!item.disabled);
  if(coverage&&(coverage.overflow||coverage.ambiguousFields!==ambiguous.length||
    reviewItems.some(row=>row.status==='ambiguous'&&!safelyDeferred(row))||
    reviewItems.some(row=>row.status==='unavailable'&&row.required)))return null;
  const reasons=new Map();let priorUnprocessed=0;
  // 전진 경계는 같은 관찰에 남은 편집 항목만 다룬다. 과거 단계 ref를 현재 화면에 붙이지 않는다.
  if(coverage?.existingUnverifiedFields){
    const existing=reviewItems.filter(row=>row.status==='existing_unverified');
    if(!currentFieldsOnly&&existing.length!==coverage.existingUnverifiedFields)return null;
    for(const row of existing){
      const field=current.get(row.fieldKey),element=field&&observation.elements.find(item=>item.ref===field.elementRef);
      if(!element||field.status!=='existing_unverified'||GENERIC_RISK.test(element.name+' '+element.context))return null;
      reasons.set(element.ref,'existing_value_requires_approved_comparison');
    }
  }
  if(coverage?.unprocessedFields){
    const remaining=reviewItems.filter(row=>row.status==='unprocessed');
    if(!currentFieldsOnly&&remaining.length!==coverage.unprocessedFields)return null;
    for(const row of remaining){
      if(!current.has(row.fieldKey)){priorUnprocessed++;continue;}
      const field=current.get(row.fieldKey),element=observation.elements.find(item=>item.ref===field.elementRef);
      if(!element||field.status!=='unprocessed'||element.disabled||GENERIC_RISK.test(element.name+' '+element.context))return null;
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
  const remainingRecords=currentFieldsOnly?[]:completion.remainingSourceRecords??[];
  if(!reasons.size&&!priorUnprocessed&&!remainingRecords.length)return null;
  const feedback={event:'validation_feedback',result:currentFieldsOnly?'next_step_blocked':'save_blocked',write_dispatched:false,
    issues:[...reasons].map(([ref,issue])=>({ref,issue})),
    ...(priorUnprocessed?{prior_step_unprocessed:priorUnprocessed}:{}),
    ...(remainingRecords.length?{compatible_records_unconfirmed:remainingRecords.map(item=>({record:item.sourceGroupAlias,status:item.status}))}:{}),
    instruction:'Reconsider the next action from this unchanged observation. Compare existing values with approved originals without changing them. Preserve completed inputs. Leave deferred empty optional fields unchanged and work on the remaining issues. Do not guess missing data.'};
  // 큰 양식은 같은 이유의 ref를 묶는다. 누락 없이 압축하며 한도를 넘으면 계속 중단한다.
  const text=JSON.stringify(feedback);if(text.length<=2000)return text;
  const groups=new Map();for(const {ref,issue} of feedback.issues){if(!groups.has(issue))groups.set(issue,[]);groups.get(issue).push(ref);}
  const compact=JSON.stringify({...feedback,issues:[...groups].map(([issue,refs])=>({issue,refs})),
    issueCount:feedback.issues.length});return compact.length<=2000?compact:null;
}
