import { randomUUID } from 'node:crypto';
import { captureGenericActionPage } from './generic-action-observer.mjs';
import { inspectGenericSelectedFiles } from './generic-file-selection.mjs';
import { inputAuthenticationRequired } from './input-authentication.mjs';
import { genericDigest,genericPlanDigest,genericRequire } from './generic-action-policy.mjs';
import {deliverGenericReceipt} from './generic-receipt-delivery.mjs';
import {eligibleMrsEffect,recheckMrsPhotoEffect,recordMrsEffectRecheck} from './generic-mrs-effect-recheck.mjs';
import {eligibleMrsSelection,recheckMrsSelectionEffect,recordMrsSelectionRecheck,resolvedMrsSelectionRecheck,currentMrsCompletionExpectations} from './generic-mrs-selection-recheck.mjs';
import {eligibleMrsUntransferred,recheckMrsUntransferred,recordMrsUntransferred} from './generic-mrs-untransferred-recheck.mjs';
import {recheckMrsTransferred} from './generic-mrs-transferred-recheck.mjs';
import {recheckSavedMrsSteps} from './generic-mrs-saved-resume.mjs';

const key=job=>'generic-job-'+job.id;
const verifiedKey=row=>[row.operationId,row.materialRef,row.sourceSha256].join(':');
const acknowledgements=row=>row.receipts.map(receipt=>({operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt)}))
  .sort((left,right)=>left.operationId.localeCompare(right.operationId));

/** 미저장 DOM은 이 앱 프로세스 메모리에만 둔다. 보호 기록은 재입력 권한이 아니다. */
export function createGenericPausedSessions({store,now=Date.now,ttlMs=10*60*1000}){
  let held=null,timer=null,writing=Promise.resolve();
  const write=row=>{const journal=structuredClone(row.journal);
    writing=writing.catch(()=>{}).then(()=>store.write(key(row.job),journal));return writing;};
  async function close(reason='closed'){
    const row=held;if(!row)return;
    held=null;if(timer)clearTimeout(timer);timer=null;
    row.journal.pause={...row.journal.pause,state:'closed',closedReason:reason,closedAt:now(),
      browserPreserved:false,resumeAuthorized:false,persisted:false};
    await write(row).catch(()=>{});
    await row.coverage.close().catch(()=>{});await row.session.close().catch(()=>{});
    row.knownMaterials?.clear();
  }
  const expireReview=async row=>{
    if(held!==row)return;
    row.journal.pause={...row.journal.pause,state:'held_read_only',reviewExpired:true,resumeAuthorized:false,
      browserPreserved:true,persisted:false};
    await write(row).catch(()=>{});
  };
  const valid=async(device,job,assertOwner,requireAuthorization=true)=>{
    await assertOwner();
    genericRequire(held&&held.job.id===job.id&&held.device.ownerId===device.ownerId&&held.device.deviceId===device.deviceId&&
      job.ownerId===device.ownerId&&job.deviceId===device.deviceId,'PC_GENERIC_PAUSED_SESSION_UNAVAILABLE');
    if(held.session.page.isClosed()){
      await close('browser_closed');throw Error('PC_GENERIC_PAUSED_SESSION_UNAVAILABLE');
    }
    if(now()>=held.journal.pause.reviewExpiresAt&&!held.journal.pause.reviewExpired)await expireReview(held);
    if(requireAuthorization){
      // 웹 회원이 같은 작업을 다시 승인한 경우에도 여기서는 읽기 점검만 한다.
      // 실제 실행권은 중앙 resume 응답과 take의 동일 프로그램 대조 뒤에 받는다.
      const until=Math.min(Date.parse(job.expiresAt??held.program.expiresAt),Date.parse(device.expiresAt));
      genericRequire(now()<until,'PC_GENERIC_RESUME_AUTHORIZATION_EXPIRED');
      genericRequire(['needs_review','observing'].includes(job.state),'PC_GENERIC_RESUME_JOB_CHANGED');
    }
    return held;
  };
  return {
    get occupied(){return !!held;},
    async retain(row){
      genericRequire(!held&&!row.session.page.isClosed(),'PC_GENERIC_PAUSED_SESSION_BUSY');
      const expiresAt=Math.min(Date.parse(row.program.expiresAt),Date.parse(row.device.expiresAt));
      genericRequire(Number.isFinite(expiresAt),'PC_GENERIC_PAUSED_SESSION_EXPIRED');
      const reviewExpiresAt=Math.min(now()+ttlMs,expiresAt);
      row.journal.pause={schemaVersion:'generic-live-pause.v1',state:'held',pausedAt:now(),expiresAt,
        reviewExpiresAt,browserPreserved:true,resumeAuthorized:false,persisted:false,receiptsSha256:genericPlanDigest(acknowledgements(row))};
      row.resumeId=null;row.proof=null;
      await write(row);held=row;
      // 검토 시간은 쓰기 권한이 아니다. 만료로 미저장 DOM을 지우지 않으며 중앙 승인 기한은 연장하지 않는다.
      timer=setTimeout(()=>void expireReview(row),Math.max(1,reviewExpiresAt-now()));timer.unref?.();
      return true;
    },
    async status({device,job,assertOwner}){
      try{const row=await valid(device,job,assertOwner,false),expired=now()>=Math.min(Date.parse(job.expiresAt??row.program.expiresAt),Date.parse(device.expiresAt));
        return {available:!expired&&['needs_review','observing'].includes(job.state),browserPreserved:true,persisted:false,
        resumeAuthorized:false,expiresAt:new Date(row.journal.pause.expiresAt).toISOString(),
        reviewExpired:!!row.journal.pause.reviewExpired,writeAuthorizationExpired:expired,
        ...(expired?{reason:'PC_GENERIC_RESUME_AUTHORIZATION_EXPIRED'}:{}),
        confirmedOperations:row.journal.acknowledgedOperations?.length??0};}
      catch(error){if(error.message?.startsWith('PC_APP_'))throw error;return {available:false,browserPreserved:false,
        persisted:false,resumeAuthorized:false,reason:'PC_GENERIC_PAUSED_SESSION_UNAVAILABLE'};}
    },
    async inspect({device,job,assertOwner,transport,signal,assertPublicUrl,recoverAuthentication,openReadback}){
      const row=await valid(device,job,assertOwner),page=row.session.page;
      await recoverAuthentication?.(row);
      genericRequire(new URL(page.url()).origin===row.program.origin&&!await inputAuthenticationRequired(page,row.program.origin),
        'PC_GENERIC_RESUME_LOGIN_REQUIRED');
      genericRequire(!Object.values(row.journal.actions).some(item=>item.status!=='completed'||item.receipt?.status==='needs_review'&&!eligibleMrsEffect(item.receipt)&&!eligibleMrsSelection(item.receipt)&&!eligibleMrsUntransferred(item.receipt)),
        'PC_GENERIC_RESUME_ACTION_UNCONFIRMED');
      const acknowledged=new Set(row.journal.acknowledgedOperations??[]);
      if(transport)for(const receipt of row.receipts){
        if(acknowledged.has(receipt.operationId))continue;
        await assertOwner();
        await deliverGenericReceipt({transport,device,job:row.job,program:row.program,receipt,journal:row.journal,signal,persist:()=>write(row)});
        acknowledged.add(receipt.operationId);
      }
      genericRequire(row.receipts.every(receipt=>acknowledged.has(receipt.operationId)),'PC_GENERIC_RESUME_ACK_MISSING');
      genericRequire(!row.receipts.some(receipt=>receipt.saveRequested),'PC_GENERIC_RESUME_SAVE_REQUIRES_RECHECK');
      const saved=await recheckSavedMrsSteps(row,{openReadback,check:assertOwner});
      const effects=[];
      for(const receipt of row.receipts.filter(r=>eligibleMrsEffect(r)||eligibleMrsSelection(r)||eligibleMrsUntransferred(r))){
        const historical=row.journal.readbackExpectations?.find(e=>e.operationId===receipt.operationId);
        const accepted=row.journal.effectRechecks?.find(p=>p.receipt.operationId===receipt.operationId);
        if(historical&&saved.pages.has(historical.pageUrl)&&accepted&&
          row.journal.acceptedEffectRechecks?.includes(genericPlanDigest(accepted))&&genericPlanDigest(accepted.receipt)===genericPlanDigest(receipt)){
          effects.push(accepted);continue;
        }
        const resolved=(eligibleMrsSelection(receipt)||eligibleMrsUntransferred(receipt))&&resolvedMrsSelectionRecheck(row,receipt);
        if(resolved){effects.push(resolved);continue;}
        const previous=row.journal.effectRecheckObservations?.[receipt.operationId];
        const observation=await store.read(previous??row.journal.latestObservationKey);
        const selection=eligibleMrsSelection(receipt),transferred=eligibleMrsUntransferred(receipt)&&!!row.journal.protocol?.completedUploadFailures?.[receipt.operationId],
          untransferred=eligibleMrsUntransferred(receipt)&&!transferred;
        const result=await (transferred?recheckMrsTransferred:untransferred?recheckMrsUntransferred:selection?recheckMrsSelectionEffect:recheckMrsPhotoEffect)({row,receipt,observation,assertOwner,assertPublicUrl});
        (untransferred?recordMrsUntransferred:selection?recordMrsSelectionRecheck:recordMrsEffectRecheck)(row,result);effects.push(result.proof);
        row.journal.effectRecheckObservations??={};row.journal.effectRecheckObservations[receipt.operationId]=previous??row.journal.latestObservationKey;
        await write(row);
      }
      const expectations=row.journal.readbackExpectations??[];
      genericRequire(expectations.length===row.receipts.reduce((sum,receipt)=>sum+(receipt.fileMaterials?.length??(receipt.materialRef?1:0)),0),
        'PC_GENERIC_RESUME_EVIDENCE_MISSING');
      genericRequire(!row.journal.protocol||row.protocol?.adapter===row.journal.protocol.adapter,'PC_GENERIC_RESUME_PROTOCOL_UNAVAILABLE');
      const snapshot=await captureGenericActionPage(page,{allowedOrigin:row.program.origin,ownerId:device.ownerId,jobId:job.id,
        siteSessionId:row.journal.siteSessionId,allowLoopbackForTest:row.allowLoopbackForTest,assertCurrent:assertOwner,protocol:row.protocol});
      let retained=new Map();
      try{
        await row.coverage.observe(snapshot,row.sequence);
        // 이전 앱이 실제 입력 확인 뒤 ACK 단계에서 중단된 경우, 누락된 로컬 연결만 복구한다.
        // 원래 영수증은 수정하지 않으며 DOM 쓰기/파일 전송/저장은 수행하지 않는다.
        for(const receipt of row.receipts){
          if(saved.operations.has(receipt.operationId))continue;
          if(!receipt.verified||!receipt.materialRef||receipt.fileMaterials||receipt.saveRequested)continue;
          const matched=expectations.filter(e=>e.operationId===receipt.operationId);
          if(matched.length!==1||matched[0].file)continue;
          const expected=matched[0],fields=row.coverage.currentFields(snapshot);
          const candidates=fields.filter(f=>f.fieldKey===expected.fieldKey);
          if(candidates.length!==1||candidates[0].status==='confirmed')continue;
          const field=candidates[0],target=snapshot.targets.get(field.elementRef),material=row.knownMaterials?.get(receipt.materialRef);
          genericRequire(target&&material?.sha256===expected.sourceSha256&&receipt.sourceSha256===expected.sourceSha256&&
            genericDigest(target.meta.state)===expected.stateSha256&&
            genericDigest({tag:target.meta.tag,type:target.meta.type,role:target.meta.role,name:target.meta.name,context:target.meta.context})===genericDigest(expected.surface),
            'PC_GENERIC_RESUME_VALUE_CHANGED');
          if(expected.protocol)genericRequire(row.protocol?.adapter===expected.protocol.adapter&&
            genericPlanDigest(target.protocolBinding)===genericPlanDigest(expected.protocol.binding),'PC_GENERIC_RESUME_PROTOCOL_CHANGED');
          const local={...receipt,elementRef:field.elementRef,...(receipt.selection?.controlledElementRef?
            {selection:{...receipt.selection,controlledElementRef:field.elementRef}}:{})};
          await row.protocol?.record(snapshot,local,material);await row.coverage.receipt(snapshot,local);
          row.journal.readOnlyReceiptRepairs??=[];row.journal.readOnlyReceiptRepairs.push({operationId:receipt.operationId,
            receiptSha256:genericPlanDigest(receipt),fieldKey:expected.fieldKey,writeDispatched:false});await write(row);
        }
        const fields=row.coverage.currentFields(snapshot),verified=[],pendingSelections=[],retainedChecks=[];
        const effectIds=new Set([...saved.operations,...effects.map(p=>p.receipt.operationId)]);
        // 업로드 뒤 선택기를 제거하는 양식은 원래 승인 칸의 표시와 실제 파일 바이트를 읽어 재개한다.
        for(const expected of expectations.filter(e=>e.file&&!e.protocol?.binding?.photo&&!effectIds.has(e.operationId)&&!fields.some(f=>f.fieldKey===e.fieldKey))){
          const original=row.receipts.find(r=>r.operationId===expected.operationId),material=row.knownMaterials?.get(expected.materialRef);
          if(!original?.verified||!original.uploadCompleteVerified||!row.protocol?.verifyRetainedFile)continue;
          genericRequire(material?.sha256===expected.sourceSha256&&original.sourceSha256===expected.sourceSha256,'PC_GENERIC_RESUME_FILE_CHANGED');
          const files=await row.protocol.verifyRetainedFile({protocolBinding:expected.protocol.binding,meta:expected.surface},expected);
          genericRequire(Array.isArray(files)&&files.length===1&&files[0].sha256===expected.sourceSha256&&files[0].name===expected.file.name&&
            files[0].sizeBytes===expected.file.sizeBytes&&files[0].mimeType===expected.file.mimeType,'PC_GENERIC_RESUME_FILE_CHANGED');
          effectIds.add(expected.operationId);retainedChecks.push({operationId:expected.operationId,fieldKey:expected.fieldKey,stateSha256:expected.stateSha256,
            verification:'same_session_attachment_reference',fileBytesVerified:true,persisted:false});
        }
        const absent=expectations.filter(expected=>!effectIds.has(expected.operationId)&&expected.fieldKey&&!fields.some(field=>field.fieldKey===expected.fieldKey));
        if(absent.length&&typeof row.coverage.readRetainedFields==='function')
          retained=await row.coverage.readRetainedFields(page,absent.map(expected=>expected.fieldKey),row.program.origin);
        if(row.protocol)for(const previous of retained.values()){
          // 모델 관찰에서 제외한 완료 항목도 같은 DOM의 읽기 대조에는 필요하다.
          // 이전 영수증·원문 hash와 아래에서 다시 대조하며 입력 대상으로 되돌리지 않는다.
          const matches=currentMrsCompletionExpectations(row.journal,row.receipts)
            .filter(item=>item.fieldKey===previous.field.fieldKey&&!effectIds.has(item.operationId));
          // 한 첨부칸의 여러 파일은 기대값도 여러 개다. 아래에서 파일마다 원본 바이트를 별도로 대조한다.
          genericRequire(matches.length>0&&matches.every(item=>item.operationId===matches[0].operationId),
            'PC_GENERIC_RESUME_EVIDENCE_MISSING');
          const expected=matches[0];
          const described=await row.protocol.restoreRetained?.(previous,expected)??await row.protocol.describe(previous.handle,previous.meta,{includeRecorded:true});
          genericRequire(!described.preserved,'PC_GENERIC_RESUME_PROTOCOL_CHANGED');
          previous.meta=described.meta;previous.protocolBinding=described.binding;
        }
        for(const expected of expectations){
          if(effectIds.has(expected.operationId)){
            verified.push({operationId:expected.operationId,materialRef:expected.materialRef,sourceSha256:expected.sourceSha256,stateSha256:expected.stateSha256});continue;
          }
          const primary=row.receipts.find(receipt=>receipt.operationId===expected.operationId);
          // 검색어 입력 ACK는 실제 옵션 선택의 증거가 아니다. 같은 원문·항목을 보존했는지만 확인해 이어간다.
          const queryOnly=primary?.verified&&primary.action==='fill'&&expected.surface.role==='combobox'&&
            !primary.selection?.labelVerified&&primary.afterStateSha256===expected.stateSha256;
          const candidates=fields.map(field=>({field,target:snapshot.targets.get(field.elementRef)}));
          const prior=retained.get(expected.fieldKey);if(prior)candidates.push({field:prior.field,target:prior});
          const matches=candidates.filter(({field,target})=>{
            const meta=target?.meta;
            const identity=expected.fieldKey?field.fieldKey===expected.fieldKey:field.operationId===expected.operationId;
            const pending=queryOnly&&field.operationId===primary.operationId&&field.status==='existing_unverified'&&
              (target===prior||!row.coverage.identityAmbiguous(snapshot,field.elementRef));
            return meta&&identity&&field.materialRef===primary.materialRef&&(field.status==='confirmed'||pending)&&
              genericDigest({tag:meta.tag,type:meta.type,role:meta.role,name:meta.name,context:meta.context})===genericDigest(expected.surface);
          });
          genericRequire(matches.length===1,'PC_GENERIC_RESUME_VALUE_CHANGED');
          const {field,target}=matches[0];
          genericRequire(target&&genericDigest(target.meta.state)===expected.stateSha256,'PC_GENERIC_RESUME_VALUE_CHANGED');
          if(queryOnly&&field.status==='existing_unverified')pendingSelections.push({operationId:expected.operationId,fieldKey:field.fieldKey});
          if(expected.file){const files=await row.protocol?.verifyRetainedFile?.(target,expected)??await inspectGenericSelectedFiles(target.handle);
            genericRequire(Array.isArray(files)&&files.filter(file=>file.sha256===expected.sourceSha256&&file.name===expected.file.name&&
              file.sizeBytes===expected.file.sizeBytes&&file.mimeType===expected.file.mimeType).length===1,'PC_GENERIC_RESUME_FILE_CHANGED');}
          if(prior)retainedChecks.push({operationId:expected.operationId,fieldKey:field.fieldKey,stateSha256:expected.stateSha256,
            verification:'same_session_retained_dom',fileBytesVerified:!!expected.file,persisted:false});
          verified.push({operationId:expected.operationId,materialRef:expected.materialRef,sourceSha256:expected.sourceSha256,stateSha256:expected.stateSha256});
        }
        genericRequire(new Set(verified.map(verifiedKey)).size===verified.length,'PC_GENERIC_RESUME_EVIDENCE_CHANGED');
        row.journal.pause.pendingSelectionOperations=pendingSelections;row.journal.pause.retainedFieldChecks=retainedChecks;await write(row);
        const proof={resumeId:row.resumeId??=randomUUID(),programId:row.program.id,siteSessionId:row.journal.siteSessionId,
          lastSequence:row.sequence,pageRevision:snapshot.observation.pageRevision,receiptsSha256:genericPlanDigest(acknowledgements(row)),
          acknowledgements:acknowledgements(row),materialScopeHash:row.program.materialScopeHash,verifiedOperations:verified,
          ...(saved.steps.length?{savedSteps:saved.steps}:{}),
          liveSession:true,submissionAuthorized:false,...(effects.some(p=>!row.journal.acceptedEffectRechecks?.includes(genericPlanDigest(p)))?
            {effectRechecks:effects.filter(p=>!row.journal.acceptedEffectRechecks?.includes(genericPlanDigest(p)))}:{})};
        row.proof=proof;return {job:row.job,proof};
      }finally{await Promise.all([...retained.values()].map(target=>target.handle.dispose().catch(()=>{})));await snapshot.close();}
    },
    async take({device,job,assertOwner,response}){
      const row=await valid(device,job,assertOwner),proof=row.proof;
      genericRequire(proof&&response?.job?.id===row.job.id&&response.job.ownerId===device.ownerId&&response.job.deviceId===device.deviceId&&
        response.job.state==='observing'&&typeof response.job.leaseToken==='string'&&response.job.leaseToken.length===64&&
        response.resume?.id===proof.resumeId&&response.resume.receiptsSha256===proof.receiptsSha256&&
        response.resume.pageRevision===proof.pageRevision&&response.resume.lastSequence===proof.lastSequence&&
        response.resume.nextSequence===proof.lastSequence+1&&
        response.program?.id===row.program.id&&response.program.materialScopeHash===row.program.materialScopeHash&&
        genericPlanDigest({...response.program,expiresAt:row.program.expiresAt})===genericPlanDigest(row.program)&&
        Date.parse(response.program.expiresAt)>=Date.parse(row.program.expiresAt)&&
        Date.parse(response.program.expiresAt)<=Date.parse(response.job.expiresAt),'PC_GENERIC_RESUME_AUTHORIZATION_CHANGED');
      if(response.program.expiresAt!==row.program.expiresAt){row.journal.approvalRenewals??=[];
        row.journal.approvalRenewals.push({previousExpiresAt:row.program.expiresAt,expiresAt:response.program.expiresAt,resumeId:proof.resumeId});}
      row.program=response.program;row.journal.programHash=genericDigest(row.program);
      row.job=response.job;row.journal.pause={...row.journal.pause,state:'resuming',resumeId:proof.resumeId,resumeAuthorized:true,
        expiresAt:Math.min(Date.parse(row.program.expiresAt),Date.parse(device.expiresAt))};
      row.journal.pendingResumeRevision=proof.pageRevision;
      if(proof.effectRechecks?.length)row.journal.acceptedEffectRechecks=[...new Set([
        ...(row.journal.acceptedEffectRechecks??[]),...proof.effectRechecks.map(genericPlanDigest)])];
      try{await write(row);}catch(error){await close('resume_record_failed');throw error;}
      genericRequire(held===row&&!row.session.page.isClosed()&&now()<row.journal.pause.expiresAt,'PC_GENERIC_PAUSED_SESSION_UNAVAILABLE');
      held=null;if(timer)clearTimeout(timer);timer=null;return row;
    },
    /**
     * 사용자가 지원을 닫았으면(중앙 상태가 그만둠·지원 완료 표시) 보관한 지원서 창을 닫아 다음 작업을 받을 수 있게 한다.
     * 중앙에서 읽은 작업 상태가 닫힘일 때만 닫는다. 다른 작업·다른 계정의 창은 건드리지 않는다.
     */
    async discard({device,job,assertOwner}){
      await assertOwner();
      if(!held||held.job.id!==job.id||held.device.ownerId!==device.ownerId||held.device.deviceId!==device.deviceId||
        job.ownerId!==device.ownerId||!['cancelled','submitted'].includes(job.state))return {closed:false};
      await close('closed_by_user');return {closed:true};
    },
    close,
  };
}
