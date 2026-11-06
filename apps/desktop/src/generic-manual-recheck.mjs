import { captureGenericActionPage } from './generic-action-observer.mjs';
import { inspectGenericSelectedFiles } from './generic-file-selection.mjs';
import { genericDigest, genericRequire } from './generic-action-policy.mjs';

/** 수동 전환 전후를 같은 DOM 신원으로 비교한다. 원문/파일 bytes는 기록하지 않는다. */
export async function captureManualBaseline({page,context,coverage,sequence}) {
  const snapshot=await captureGenericActionPage(page,context);
  let retained=new Map();
  try {
    await coverage.observe(snapshot,sequence);
    const keys=coverage.state.fields.map(field=>field.fieldKey);
    retained=await coverage.readRetainedFields(page,keys,context.allowedOrigin);
    const fields=[];
    for(const [fieldKey,target] of retained){
      const row=coverage.state.fields.find(field=>field.fieldKey===fieldKey);
      const files=target.meta.type==='file'?await inspectGenericSelectedFiles(target.handle):undefined;
      genericRequire(files!==null,'PC_GENERIC_MANUAL_FILE_UNCONFIRMED');
      fields.push({fieldKey,scopeKey:row.scopeKey,stateSha256:genericDigest(target.meta.state),
        ...(files?{filesSha256:genericDigest(files)}:{}),
        ...(row.operationId?{operationId:row.operationId}:{})});
    }
    return {pageRevision:snapshot.observation.pageRevision,pageUrlSha256:genericDigest(snapshot.pageUrl),fields};
  }finally{await Promise.all([...retained.values()].map(target=>target.handle.dispose().catch(()=>{})));await snapshot.close();}
}

/** 기존 AI 확인 값을 수동으로 고친 경우 기존 승인/영수증을 재사용하지 않는다. */
export async function compareManualReturn({page,context,coverage,sequence,before}) {
  const after=await captureManualBaseline({page,context,coverage,sequence});
  const changed=before.fields.filter(prior=>{
    const current=after.fields.find(row=>row.fieldKey===prior.fieldKey);
    return !current||current.stateSha256!==prior.stateSha256||current.filesSha256!==prior.filesSha256||current.scopeKey!==prior.scopeKey;
  });
  const additions=after.fields.filter(current=>!before.fields.some(prior=>prior.fieldKey===current.fieldKey));
  // 앞서 본 반복 묶음의 행을 임의 순서로 다시 연결하지 않는다. 새 값은 다음 관찰의 기존 값으로 남는다.
  const conflicting=changed.filter(row=>row.operationId||row.scopeKey);
  const addedGroups=additions.filter(row=>row.scopeKey);
  const requiresReview=conflicting.length>0||addedGroups.length>0;
  return {resumeAllowed:!requiresReview,
    evidence:{schemaVersion:'manual-browser-return.v1',beforeRevision:before.pageRevision,afterRevision:after.pageRevision,
      beforeUrlSha256:before.pageUrlSha256,afterUrlSha256:after.pageUrlSha256,
      changedFields:changed.map(row=>({fieldKey:row.fieldKey,beforeStateSha256:row.stateSha256,
        afterStateSha256:after.fields.find(current=>current.fieldKey===row.fieldKey)?.stateSha256??null,
        ...(row.filesSha256?{beforeFilesSha256:row.filesSha256,
          afterFilesSha256:after.fields.find(current=>current.fieldKey===row.fieldKey)?.filesSha256??null}:{}),
        ...(row.operationId?{supersededOperationId:row.operationId}:{})})),
      addedFieldKeys:additions.map(row=>row.fieldKey),addedGroupKeys:[...new Set(addedGroups.map(row=>row.scopeKey))],requiresReview,
      automatedInput:false,persisted:false,submissionAuthorized:false}};
}
