/** 자료가 있는 독립 첨부 칸만 다시 판단한다. 파일 선택·업로드 승인은 기존 경로가 수행한다. */
const FILE_REVIEW_VERSION='caption-shortlist-v3';
export function genericFileReconsideration({action,completion,observation,currentFields=[],attempts=[],remainingSteps}){
  if(!['needs_user_input','done'].includes(action)||remainingSteps<1||attempts.length>=8||
    attempts.filter(a=>a.reviewVersion===FILE_REVIEW_VERSION).length>=4||
    observation.unreadReasons?.length||completion.mismatchedApproved.length||completion.pendingUploads.length)return null;
  for(const file of completion.unresolvedFiles){
    if(file.approvedCandidateCount!==1)continue;
    const element=observation.elements.find(e=>e.ref===file.elementRef),field=currentFields.find(f=>f.elementRef===file.elementRef);
    if(!element||element.type!=='file'||element.disabled||element.valuePresent!==false||!field||field.status!=='unprocessed'||
      attempts.some(a=>a.fieldKey===field.fieldKey&&a.stateSha256===element.stateSha256&&a.reviewVersion===FILE_REVIEW_VERSION))continue;
    return {reviewVersion:FILE_REVIEW_VERSION,fieldKey:field.fieldKey,pageRevision:observation.pageRevision,stateSha256:element.stateSha256,ref:element.ref,
      feedback:JSON.stringify({event:'validation_feedback',result:'independent_file_pending',ref:element.ref,write_dispatched:false,
        instruction:'One compatible approved file is available for this empty attachment field. Reconsider this field separately from missing answers elsewhere. Decide using the approved file metadata. Do not invent a file, replace existing content, save, submit, or claim the whole form is complete. If matching remains uncertain, request user input.'})};
  }
  return null;
}
export function genericFileFocus(observation,focus,currentFields=[]){
  if(!focus||observation.pageRevision!==focus.pageRevision)return observation;
  const field=currentFields.find(f=>f.fieldKey===focus.fieldKey&&f.status==='unprocessed');
  const element=observation.elements.find(e=>e.ref===field?.elementRef&&e.type==='file'&&!e.disabled&&e.valuePresent===false&&e.stateSha256===focus.stateSha256);
  return element?{...observation,elements:[element]}:observation;
}
