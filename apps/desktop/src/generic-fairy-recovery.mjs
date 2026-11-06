import { FAIRY_ADAPTER,fairyAt,fairyBinding,fairySet,fairyHash } from './fairy-form.mjs';
import { fairyFileReference } from './fairy-upload.mjs';
import { draftManifestHash } from './draft-save-runner.mjs';
import { genericDigest,genericPlanDigest,genericRequire } from './generic-action-policy.mjs';

const fail=(ok,code='PC_GENERIC_RECOVERY_EVIDENCE_INVALID')=>genericRequire(ok,code);
const same=(a,b)=>draftManifestHash(a)===draftManifestHash(b);
const blank=value=>value===undefined||value===null||value==='';

/** 만료한 작업은 권한이 아닌 원본 증거로만 사용한다. DOM/파일 목록은 복원하지 않는다. */
export function prepareGenericFairyRecovery({prior,program,target,current,device}){
  fail(program.protocolRecoverySourceJobId&&prior?.schema==='generic-action-job.v1'&&
    prior.jobId===program.protocolRecoverySourceJobId&&prior.jobId!==program.jobId&&
    prior.ownerId===device.ownerId&&prior.deviceId===device.deviceId&&program.ownerId===device.ownerId&&
    program.deviceId===device.deviceId&&Date.parse(program.expiresAt)>Date.now());
  const state=prior.protocol;
  fail(state?.adapter===FAIRY_ADAPTER&&same(state.target,target)&&same(state.before,current),
    'PC_GENERIC_RECOVERY_BASELINE_CHANGED');
  fail(!state.draft&&!state.unverifiedDraft&&!prior.receipts?.some(row=>row.saveRequested),
    'PC_GENERIC_RECOVERY_SAVE_UNCERTAIN');
  fail(Object.values(prior.actions??{}).every(row=>row.status==='completed'&&row.receipt?.status!=='needs_review'),
    'PC_GENERIC_RECOVERY_ACTION_UNCERTAIN');
  const rows=Object.values(state.fields??{}),entries=[],fields=[];
  fail(rows.length>0&&rows.length<=30&&new Set(rows.map(row=>row.materialRef)).size===rows.length);
  let groupId,rowIndex;
  for(const row of rows){
    const binding=fairyBinding(current.form,row.binding?.name),receipt=prior.receipts?.find(item=>item.operationId===row.operationId);
    const material=program.approvedMaterials?.find(item=>item.materialRef===row.materialRef&&item.sha256===row.sourceSha256);
    fail(binding&&same(binding,row.binding)&&receipt?.verified===true&&receipt.persisted!==true&&
      receipt.submissionAuthorized===false&&receipt.materialRef===row.materialRef&&receipt.sourceSha256===row.sourceSha256&&
      prior.acknowledgedOperations?.includes(row.operationId)&&
      same(prior.actions[row.operationId]?.receipt,receipt)&&material,'PC_GENERIC_RECOVERY_RECEIPT_CHANGED');
    // 기존 저장 행은 절대로 복구 대상으로 덮지 않는다. 현재 정의의 바로 다음 한 행만 지원한다.
    fail(binding.row===(current.form.values[binding.groupId]?.length??0)&&!binding.conditional&&
      blank(fairyAt(current.form.values,binding.path)),'PC_GENERIC_RECOVERY_TARGET_CHANGED');
    groupId??=binding.groupId;rowIndex??=binding.row;
    fail(groupId===binding.groupId&&rowIndex===binding.row&&!binding.search,'PC_GENERIC_RECOVERY_SCOPE_UNSUPPORTED');
    const entry={...structuredClone(row),binding,material:structuredClone(material)};
    const field={operationId:row.operationId,receiptSha256:genericPlanDigest(receipt),materialRef:row.materialRef,
      sourceSha256:row.sourceSha256,fieldBindingSha256:draftManifestHash(binding)};
    if(row.file){
      const upload=state.uploads?.[binding.name],reference=fairyFileReference(upload?[upload.reference]:null);
      fail(material.kind==='file'&&binding.mode==='file'&&receipt.action==='upload'&&receipt.uploadCompleteVerified===true&&
        reference&&upload.sha256===row.sourceSha256&&upload.fieldName===binding.name&&upload.sectionId===binding.sectionId&&
        upload.size===reference.filesize&&receipt.protocolUpload?.sourceSha256===row.sourceSha256&&
        receipt.protocolUpload.referenceSha256===genericPlanDigest(reference),'PC_GENERIC_RECOVERY_UPLOAD_UNCONFIRMED');
      entry.upload=structuredClone(upload);field.fileReferenceSha256=genericPlanDigest(reference);
    }else{
      fail(material.kind==='profile'&&['text','number','date','radio'].includes(binding.mode)&&
        ['fill','select','check'].includes(receipt.action)&&typeof row.text==='string'&&fairyHash(row.text)===row.sourceSha256,
        'PC_GENERIC_RECOVERY_ORIGINAL_CHANGED');
    }
    entries.push(entry);fields.push(field);
  }
  const evidence={version:'fairy-prepared-draft-recovery.v1',priorJobId:prior.jobId,priorProgramId:prior.programId,
    previousBaselineSha256:draftManifestHash(state.before),currentBaselineSha256:draftManifestHash(current),
    principalSha256:current.principalSha256,fields:fields.sort((a,b)=>a.operationId.localeCompare(b.operationId))};
  return {evidence,entries,accepted:false,groupId,row:rowIndex};
}

/** 사이트가 만든 임시저장 본문의 빈 칸에만 기존 승인 증거를 결합한다. */
export function composeGenericFairyRecovery(body,recovery){
  fail(recovery?.accepted===true&&Buffer.isBuffer(body)&&body.length>0&&body.length<2_000_000,
    'PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
  const values=JSON.parse(body.toString());fail(values.btnMode==='tempSave','PC_DRAFT_FINAL_SUBMISSION_BLOCKED');
  for(const entry of recovery.entries){
    const {binding}=entry,current=fairyAt(values,binding.path);
    fail(blank(current)||entry.file&&Array.isArray(current)&&current.length===0,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
    if(entry.file){
      const count=fairyAt(values.fileCount,binding.path);
      fail(count===0||count==='0','PC_DRAFT_FILE_COUNT_CHANGED');
      fairySet(values,binding.path,[structuredClone(entry.upload.reference)]);
      fairySet(values.fileCount,binding.path,typeof count==='string'?'1':1);
    }else{
      const value=binding.mode==='radio'?binding.options.find(item=>item.label===entry.text)?.value:entry.text;
      fail(typeof value==='string','PC_GENERIC_RECOVERY_ORIGINAL_CHANGED');fairySet(values,binding.path,value);
    }
  }
  return Buffer.from(JSON.stringify(values));
}

export function genericFairyRecoveryExpectations(recovery,target,operationId){
  if(!recovery?.accepted)return [];
  return recovery.entries.map(entry=>({operationId,materialRef:entry.materialRef,sourceSha256:entry.sourceSha256,
    pageUrl:target.pageUrl,stateSha256:entry.file?genericDigest([]):genericDigest(entry.text),
    protocol:{adapter:FAIRY_ADAPTER,binding:entry.binding,selection:null,reference:entry.upload?.reference??null},
    ...(entry.file?{file:{sha256:entry.sourceSha256,sizeBytes:entry.upload.size,name:entry.upload.name}}:{})}));
}
