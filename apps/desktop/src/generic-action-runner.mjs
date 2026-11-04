import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { AgentError } from './agent-client.mjs';
import { inputAuthenticationRequired } from './input-authentication.mjs';
import { captureGenericActionPage } from './generic-action-observer.mjs';
import { executeGenericAction } from './generic-action-executor.mjs';
import { verifyGenericRequest } from './generic-request-validator.mjs';
import { genericReadbackExpectation,verifyGenericReadback } from './generic-action-readback.mjs';
import { inspectGenericCompletion } from './generic-action-completion.mjs';
import { createGenericCoverage,genericCoverageSaveReady } from './generic-action-coverage.mjs';
import { genericSaveRecoveryFeedback } from './generic-save-recovery.mjs';
import { modelElements,actionHistory,executionState } from './generic-action-observation.mjs';
import { createGenericActionPolicy,GENERIC_DRAFT,genericDigest,genericIrreversibleUrl,genericPlanDigest,genericRequire,validateGenericAction } from './generic-action-policy.mjs';

/** 모델에는 현재 원문 대신 존재 여부/해시를 보낸다. 후보를 임의로 잘라내지 않는다. */
export const genericModelElements=modelElements;

/** 모델 호출 전 분량 검증 실패를 행동 실패나 모델 오답으로 바꾸지 않는다. */
export function genericActionFailureCode(error) {
  const code=error?.code??error?.message;
  if(code==='WEB_ACTION_MODEL_CONTEXT_EXCEEDED')return 'PC_INPUT_MODEL_CONTEXT_EXCEEDED';
  if(code==='WEB_ACTION_TOKENIZER_UNAVAILABLE')return 'PC_INPUT_TOKENIZER_UNAVAILABLE';
  return /^PC_[A-Z_]{1,70}$/.test(code??'')?code:'PC_INPUT_ACTION_UNCONFIRMED';
}

function programValid(program,job,device) {
  genericRequire(program && program.id && program.ownerId===device.ownerId && program.deviceId===device.deviceId &&
    program.jobId===job.id && program.origin===new URL(job.applicationUrl).origin && Date.parse(program.expiresAt)>Date.now() &&
    program.inputAuthorized===true && program.submissionAuthorized===false && /^[a-f0-9]{64}$/.test(program.materialScopeHash) &&
    Array.isArray(program.allowedActions) && program.allowedActions.every(action=>['click','fill','select','check','upload','done','needs_user_input'].includes(action)) &&
    Number.isInteger(program.maxSteps)&&program.maxSteps>0&&program.maxSteps<=200,'PC_INPUT_PROGRAM_NOT_AUTHORIZED');
}

/** 기존 기기 인증을 사용하는 중앙 연결. 응답 속 inputAuthorized는 서버 조회 후에만 검사한다. */
export function genericActionTransport(client) {
  return {
    program:(device,job,signal)=>client.actionCall(device,job,'program',{programId:job.actionProgram?.id??null},signal),
    suggest:(device,job,body,signal)=>client.actionCall(device,job,'suggest',body,signal),
    authorize:(device,job,body,signal)=>client.actionCall(device,job,'authorize',body,signal),
    authorizeRequest:(device,job,body,signal)=>client.actionCall(device,job,'request-authorize',body,signal),
    resolve:(device,job,body,signal)=>client.actionCall(device,job,'resolve',body,signal),
    receipt:(device,job,body,signal)=>client.actionCall(device,job,'receipt',body,signal),
    result:(device,job,body,signal)=>client.actionCall(device,job,'result',body,signal),
    async file(device,job,body,metadata,signal) {
      genericRequire(Number.isSafeInteger(metadata.sizeBytes)&&metadata.sizeBytes>0&&metadata.sizeBytes<=10*1024*1024,'PC_FILE_METADATA_INVALID');
      const response=await client.fetcher(client.origin+client.devicePath(device,`/input/jobs/${job.id}/actions/file`),{
        method:'POST',redirect:'error',credentials:'omit',headers:{'Content-Type':'application/json',Authorization:'Bearer '+device.credential},
        body:JSON.stringify({...body,leaseToken:job.leaseToken,expectedOwnerId:device.ownerId}),
        signal:signal?AbortSignal.any([signal,AbortSignal.timeout(45000)]):AbortSignal.timeout(45000),
      });
      genericRequire(response.ok && response.body && response.headers.get('content-type')?.split(';')[0]===metadata.mimeType &&
        response.headers.get('content-length')===String(metadata.sizeBytes),'PC_APPROVED_FILE_UNAVAILABLE');
      const bytes=Buffer.alloc(metadata.sizeBytes),reader=response.body.getReader();let offset=0;
      try {for(;;){signal?.throwIfAborted();const item=await reader.read();if(item.done)break;
        genericRequire(offset+item.value.byteLength<=bytes.length,'PC_FILE_TOO_LARGE');bytes.set(item.value,offset);offset+=item.value.byteLength;}
        genericRequire(offset===bytes.length,'PC_FILE_CONTENT_CHANGED');return bytes;
      }catch(error){bytes.fill(0);throw error;}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    },
  };
}

async function readySnapshot(page,context,signal) {
  const deadline=Date.now()+5000;let revision=null,since=0;
  while(Date.now()<deadline){
    signal.throwIfAborted();let snapshot;
    try{snapshot=await captureGenericActionPage(page,context);}catch(error){if(error.code!=='PC_GENERIC_OBSERVATION_EMPTY')throw error;}
    if(snapshot){
      if(snapshot.observation.pageRevision===revision && Date.now()-since>=150)return snapshot;
      if(snapshot.observation.pageRevision!==revision){revision=snapshot.observation.pageRevision;since=Date.now();}
      await snapshot.close();
    }
    await wait(40,undefined,{signal});
  }
  throw new AgentError('PC_INPUT_FORM_NOT_READY');
}

/** 기존 PC 작업에 연결하는 공통 루프. 프로그램 승인이 없으면 제안도 실행도 시작하지 않는다. */
export async function runGenericActionJob({job,device,jobs,transport,store,openPage,openReadback,assertOwner,assertPublicUrl,signal,
  notify=(_state,_message)=>{},allowLoopbackForTest=false}) {
  genericRequire(job.executionMode==='generic-action.v1'&&job.ownerId===device.ownerId&&job.deviceId===device.deviceId&&
    job.state==='observing','PC_INPUT_JOB_INVALID');
  const controller=new AbortController(),abort=()=>controller.abort();
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  const localSignal=controller.signal,key='generic-job-'+job.id;
  let session,policy,snapshot,timer,lastAck=Date.now(),heartbeat=Promise.resolve(),journal,sequence=0,coverage;
  let approvedMaterials=[];
  const receipts=[],history=[],knownMaterials=new Map();
  const check=async()=>{localSignal.throwIfAborted();await assertOwner();
    genericRequire(Date.now()<Date.parse(job.expiresAt)&&Date.now()<Date.parse(device.expiresAt),'PC_INPUT_SESSION_EXPIRED');};
  const ping=()=>{
    const current=heartbeat.then(async()=>{await check();const state=await jobs.event(device,job,'heartbeat');
      genericRequire(state.id===job.id&&state.ownerId===device.ownerId&&state.deviceId===device.deviceId&&
        ['observing','waiting_auth','awaiting_approval','input_queued','applying'].includes(state.state),'PC_INPUT_JOB_STOPPED');lastAck=Date.now();});
    heartbeat=current.catch(()=>{});return current;
  };
  const persist=async phase=>{journal.phase=phase;journal.sequence=sequence;journal.receipts=receipts;await store.write(key,journal);};
  try {
    await check();
    genericRequire(!genericIrreversibleUrl(new URL(job.applicationUrl)),'PC_GENERIC_FINAL_SUBMIT_BLOCKED');
    genericRequire(!await store.read(key),'PC_INPUT_RESTART_REQUIRES_REVIEW');
    let program;
    try{program=await transport.program(device,job,localSignal);}catch(error){
      if([404,409,503].includes(error.status)){notify('awaiting_program_approval','공통 자동 입력의 자료·작업 범위 승인을 기다리고 있어요. 기존 내용은 바꾸지 않습니다.');return {status:'awaiting_program_approval',inputAuthorized:false};}throw error;
    }
    programValid(program,job,device);
    // 첫 관찰/모델 호출 전에 실패해도 서버가 승인한 자료 분모를 잃지 않는다.
    approvedMaterials=program.approvedMaterials??[];
    const programHash=genericDigest(program);
    const checkProgram=async()=>{await check();const latest=await transport.program(device,job,localSignal);programValid(latest,job,device);
      genericRequire(genericDigest(latest)===programHash,'PC_INPUT_PROGRAM_CHANGED');};
    journal={schema:'generic-action-job.v1',ownerId:device.ownerId,deviceId:device.deviceId,jobId:job.id,programId:program.id,
      programHash,phase:'observing',sequence:0,actions:{},receipts:[],siteSessionId:program.siteSessionId??randomUUID()};
    coverage=createGenericCoverage();journal.coverage=coverage.state;
    await persist('observing');
    timer=setInterval(()=>{if(Date.now()-lastAck>50000){controller.abort();return;}void ping().catch(()=>controller.abort());},10000);
    session=await openPage(job,localSignal,async required=>{await check();await jobs.event(device,job,required?'auth-required':'auth-resumed');
      notify(required?'waiting_auth':'observing',required?'열린 채용 사이트 로그인 창에서 로그인해 주세요.':'로그인을 확인했어요. 자동 입력을 이어갑니다.');});
    const context={allowedOrigin:program.origin,ownerId:device.ownerId,jobId:job.id,siteSessionId:journal.siteSessionId,
      allowLoopbackForTest,assertCurrent:check};
    let proposal,request;
    policy=await createGenericActionPolicy({context:session.page.context(),page:session.page,allowedOrigin:program.origin,
      allowLoopbackForTest,assertPublicUrl,assertCurrent:check,
      verifyRequest:verifyGenericRequest,
      authorizeRequest:async({leaseId,plan,...verified})=>{await checkProgram();return transport.authorizeRequest(device,job,
        {programId:program.id,leaseId,operationId:plan.operationId,sequence,siteSessionId:journal.siteSessionId,
          observationHash:proposal.observationHash,pageRevision:plan.pageRevision,...verified},localSignal);},
      authorize:async plan=>{await checkProgram();return transport.authorize(device,job,{programId:program.id,
        observationHash:proposal.observationHash,sequence,siteSessionId:journal.siteSessionId,requestSha256:genericPlanDigest(plan),plan},localSignal);}});
    const actionJournal={
      async begin(plan){const prior=journal.actions[plan.operationId];if(prior)return prior.status==='completed'?prior:{status:'uncertain'};
        genericRequire(!Object.values(journal.actions).some(item=>item.status==='uncertain'),'PC_INPUT_RESTART_REQUIRES_REVIEW');
        journal.actions[plan.operationId]={status:'uncertain',requestSha256:plan.requestSha256};await persist('action_started');
        return {status:'reserved',fresh:true};},
      async complete(receipt){journal.actions[receipt.operationId]={status:'completed',receipt};
        if(!receipts.some(prior=>prior.operationId===receipt.operationId))receipts.push(receipt);
        await persist(receipt.status==='needs_review'?'needs_review':'action_verified');},
    };
    for(let step=0;step<program.maxSteps;step++) {
      await checkProgram();
      genericRequire(!await inputAuthenticationRequired(session.page,program.origin),'PC_LOGIN_EXPIRED');
      snapshot=await readySnapshot(session.page,context,localSignal);
      sequence++;
      await coverage.observe(snapshot,sequence);
      const observation=snapshot.observation;
      if(journal.pendingSaveRecoveryRevision){
        genericRequire(observation.pageRevision===journal.pendingSaveRecoveryRevision,'PC_GENERIC_PAGE_CHANGED');
        delete journal.pendingSaveRecoveryRevision;
      }
      request={siteSessionId:journal.siteSessionId,pageOrigin:program.origin,pageRevision:observation.pageRevision,sequence,
        goal:'승인한 공고와 자료 범위에서 현재 지원서의 항목에 원문을 입력하고 임시저장까지 진행하세요. 최종 제출은 하지 마세요.',
        history:history.slice(-4),elements:genericModelElements(observation),executionState:executionState({
          saveRequested:receipts.some(row=>row.saveRequested),readback:journal.readback,
          saveAcknowledged:receipts.some(row=>row.saveRequested&&row.network?.writeRequests>0&&
            row.network.requestHashes.every(request=>request.responseReceived&&request.httpStatus>=200&&request.httpStatus<300))})};
      if(program.anchorObservationId)Object.assign(request,{anchorObservationId:program.anchorObservationId,
        anchorObservationHash:program.anchorObservationHash,anchorPageRevision:program.anchorPageRevision});
      else genericRequire(!job.observationId,'PC_INPUT_ANCHOR_MISSING');
      const observationKey='generic-observation-'+job.id+'-'+String(sequence).padStart(4,'0');
      await store.write(observationKey,{schema:'generic-action-observation-record.v1',ownerId:device.ownerId,jobId:job.id,request});
      journal.latestObservationKey=observationKey;
      journal.suggestionHttpRequests=(journal.suggestionHttpRequests??0)+1;
      await persist('model_pending');
      proposal=await transport.suggest(device,job,request,localSignal);
      genericRequire(proposal.contractVersion==='web-action-suggestion.v1'&&proposal.jobId===job.id&&proposal.sequence===sequence&&
        proposal.siteSessionId===journal.siteSessionId&&proposal.pageRevision===observation.pageRevision&&
        /^[a-f0-9]{64}$/.test(proposal.observationHash)&&proposal.inputAuthorized===false&&proposal.submissionAuthorized===false,'PC_INPUT_ACTION_PROPOSAL_CHANGED');
      validateGenericAction(proposal.suggestion,observation);
      if(program.approvedMaterials)genericRequire(!proposal.approvedMaterials||
        genericPlanDigest(proposal.approvedMaterials)===genericPlanDigest(program.approvedMaterials),'PC_INPUT_MATERIAL_SCOPE_CHANGED');
      else approvedMaterials=proposal.approvedMaterials??approvedMaterials;
      genericRequire(program.allowedActions.includes(proposal.suggestion.action),'PC_INPUT_ACTION_OUT_OF_SCOPE');
      const chosen=observation.elements.find(element=>element.ref===proposal.suggestion.element_ref);
      if(proposal.suggestion.action==='click'&&GENERIC_DRAFT.test(chosen.name)){
        journal.unreadReasons=observation.unreadReasons;
        genericRequire(!observation.unreadReasons.length,'PC_GENERIC_UNREAD_FRAME');
        journal.completion=await inspectGenericCompletion({snapshot,expectations:journal.readbackExpectations??[],approvedMaterials});
        journal.completion.coverage=coverage.summary();
        journal.completion.blocked||=!genericCoverageSaveReady(journal.completion.coverage);
        if(journal.completion.blocked){
          const feedback=genericSaveRecoveryFeedback({completion:journal.completion,observation,
            attempts:journal.saveRecoveries?.length??0,remainingSteps:program.maxSteps-step-1,currentFields:coverage.currentFields(snapshot)});
          if(feedback){
            journal.saveRecoveries??=[];
            journal.saveRecoveries.push({sequence,pageRevision:observation.pageRevision,feedback,writeDispatched:false});
            journal.pendingSaveRecoveryRevision=observation.pageRevision;history.push(feedback);
            await persist('save_reconsideration_pending');
            await snapshot.close();snapshot=null;
            continue;
          }
        }
        await persist(journal.completion.blocked?'needs_review':'save_prepared');
        genericRequire(!journal.completion.blocked,'PC_GENERIC_INCOMPLETE_FORM');
      }
      const bound=()=>({programId:program.id,sequence,siteSessionId:journal.siteSessionId,observationHash:proposal.observationHash,
        pageRevision:observation.pageRevision,action:proposal.suggestion});
      let receipt,materialResolved=false,authorizationAttempted=false;
      try{receipt=await executeGenericAction({page:session.page,snapshot,action:proposal.suggestion,
        checkAction:plan=>{authorizationAttempted=true;return policy.checkAction(plan);},knownMaterials:[...knownMaterials.values()],
        resolveMaterial:async()=>{try{const material=await transport.resolve(device,job,bound(),localSignal);
          if(material){materialResolved=true;for(const item of material.files??[material])knownMaterials.set(item.materialRef,item);}
          else coverage.resolution(snapshot,proposal.suggestion.element_ref,{code:'PC_GENERIC_MATCH_REQUIRES_USER'});
          return material;}catch(error){coverage.resolution(snapshot,proposal.suggestion.element_ref,error);throw error;}},
        resolveFile:(material)=>transport.file(device,job,{...bound(),materialRef:material.materialRef},material.file,localSignal),
        journal:actionJournal,signal:localSignal});}
      catch(error){
        const field=coverage.field(snapshot,proposal.suggestion.element_ref);
        if(error?.code==='WEB_ACTION_MATERIAL_MISSING'&&!materialResolved&&!authorizationAttempted&&field&&!field.required&&chosen.valuePresent===false){
          journal.optionalNoMaterial??=[];
          genericRequire(!journal.optionalNoMaterial.some(row=>row.fieldKey===field.fieldKey),'PC_GENERIC_OPTIONAL_REVIEW_REPEATED');
          journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,writeDispatched:false});
          history.push(JSON.stringify({event:'material_resolution',result:'no_approved_material_for_optional_field',ref:field.elementRef,write_dispatched:false}));
          await persist('optional_material_unavailable');await snapshot.close();snapshot=null;continue;
        }
        throw error;
      }
      if(receipt.materialRef){
        try{for(const item of receipt.fileMaterials??[{materialRef:receipt.materialRef}]){
          const expected=await genericReadbackExpectation(snapshot,receipt,knownMaterials.get(item.materialRef));
          if(expected){journal.readbackExpectations??=[];journal.readbackExpectations.push(expected);}}}
        catch{journal.readbackCaptureIncomplete=true;}
      }
      if(!['done','needs_user_input'].includes(receipt.action)) {
        await persist('receipt_pending');
        const acknowledgement=await transport.receipt(device,job,{programId:program.id,receipt},localSignal);
        genericRequire(acknowledgement.accepted===true&&acknowledgement.operationId===receipt.operationId&&
          acknowledgement.receiptSha256===genericPlanDigest(receipt)&&acknowledgement.persisted===false&&
          acknowledgement.submissionAuthorized===false,'PC_INPUT_RECEIPT_UNCONFIRMED');
        journal.acknowledgedOperations=[...(journal.acknowledgedOperations??[]),receipt.operationId];
        await coverage.receipt(snapshot,receipt);
        await persist('action_verified');
      }
      if(['done','needs_user_input'].includes(receipt.action)){
        journal.completion=await inspectGenericCompletion({snapshot,expectations:journal.readbackExpectations??[],approvedMaterials});
        journal.completion.coverage=coverage.summary();
        journal.completion.blocked||=!genericCoverageSaveReady(journal.completion.coverage);
      }
      history.push(actionHistory(receipt,chosen));
      await snapshot.close();snapshot=null;
      if(receipt.saveRequested||['done','needs_user_input'].includes(receipt.action)) {
        const status=receipt.saveRequested?'save_requested_unverified':receipt.action==='done'?'model_stopped_unverified':'needs_user_input';
        await persist(status);
        let readback;
        if(receipt.saveRequested&&openReadback&&journal.readbackExpectations?.length){
          await policy.close();await persist('readback_pending');
          try{readback=await verifyGenericReadback({sourcePage:session.page,expectations:journal.readbackExpectations,
            openReadback,context,signal:localSignal,assertPublicUrl});
            if(journal.readbackCaptureIncomplete||journal.readbackExpectations.length!==receipts.reduce((sum,row)=>sum+(row.fileMaterials?.length??(row.materialRef?1:0)),0))
              readback.status='partial';
          }catch(error){journal.readbackErrorCode=/^PC_[A-Z_]+$/.test(error.message)?error.message:'PC_GENERIC_READBACK_UNCONFIRMED';}
          if(readback)journal.readback=readback;
          await persist(status);
        }
        await transport.result(device,job,{programId:program.id,status,receipts,submissionAuthorized:false,
          ...(readback?{readback}:{}),...(journal.completion?{completion:journal.completion}:{})},localSignal);
        notify('needs_review',readback?.status==='verified'?'입력한 자료를 새 연결에서 다시 확인했어요. 지원서 전체의 누락 항목은 확인이 필요합니다.':
          status==='save_requested_unverified'?'임시저장을 요청했어요. 저장된 값과 첨부 중 확인하지 못한 항목이 있어요.':'자동 입력을 멈췄어요. 남은 항목과 결과를 확인해 주세요.');
        return {status,receipts,...(readback?{readback}:{}),submissionAuthorized:false};
      }
    }
    throw new AgentError('PC_INPUT_ACTION_LIMIT');
  } catch(error) {
    const reason=genericActionFailureCode(error);
    if(journal&&coverage){
      if(snapshot)try{journal.completion=await inspectGenericCompletion({snapshot,expectations:journal.readbackExpectations??[],approvedMaterials});}catch{}
      journal.completion??={schemaVersion:'generic-completion.v1',blocked:false,approvedFileCount:approvedMaterials.filter(item=>item.kind==='file').length,
        missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[]};
      journal.completion.coverage=coverage.summary();
      journal.completion.blocked||=!genericCoverageSaveReady(journal.completion.coverage);
    }
    if(journal){journal.errorCode=reason;await persist('needs_review').catch(()=>{});}
    let reported=false;
    if(journal?.completion&&!localSignal.aborted){
      try{await transport.result(device,job,{programId:journal.programId,status:'needs_review',receipts,submissionAuthorized:false,
        errorCode:reason,completion:journal.completion},localSignal);reported=true;}catch{}
    }
    if(!reported&&!localSignal.aborted)await jobs.event(device,job,'failed',{errorCode:reason.startsWith('PC_GENERIC_')?'PC_INPUT_ACTION_UNCONFIRMED':reason}).catch(()=>{});
    notify('needs_review',reason==='PC_INPUT_MODEL_CONTEXT_EXCEEDED'?'현재 양식의 내용이 모델 처리 범위를 넘어서 멈췄어요. 이미 입력한 내용은 보존했습니다.':
      reason==='PC_INPUT_TOKENIZER_UNAVAILABLE'?'모델 입력 분량을 확인하는 서비스에 연결하지 못했어요. 현재 양식과 입력은 보존했습니다.':
      reason==='PC_GENERIC_UNREAD_FRAME'?'확인할 수 없는 다른 출처의 입력 영역이 있어 저장을 멈췄어요. 현재 입력은 보존했습니다.':
      reason==='PC_GENERIC_INCOMPLETE_FORM'?`입력·첨부 확인이 필요한 항목이 있어 저장을 멈췄어요: ${
      [...journal.completion.missingRequired,...journal.completion.mismatchedApproved,...journal.completion.pendingUploads,
        ...journal.completion.unresolvedFiles.filter(row=>row.approvedCandidateCount>0),
        ...journal.completion.coverage.items.filter(row=>['unprocessed','ambiguous','existing_unverified'].includes(row.status)||row.status==='unavailable'&&row.required)].slice(0,4).map(row=>row.label||'이름 없는 항목').join(', ')}.`:
      '작업을 멈추고 현재 결과를 보존했어요. 완료한 입력·첨부를 반복하지 않습니다.');
    throw error;
  } finally {
    if(timer)clearInterval(timer);signal?.removeEventListener('abort',abort);
    await coverage?.close();await snapshot?.close().catch(()=>{});await policy?.close().catch(()=>{});await session?.close().catch(()=>{});
  }
}
