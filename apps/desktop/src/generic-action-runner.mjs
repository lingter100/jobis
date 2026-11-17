import { randomUUID } from 'node:crypto';
import { contextRedirectGuard } from '../../../services/runner/src/redirect-guard.ts';
import { setTimeout as wait } from 'node:timers/promises';
import { AgentError } from './agent-client.mjs';
import { inputAuthenticationRequired } from './input-authentication.mjs';
import { inputReadOrigins,inputSessionPolicy,captureInputState,InputSiteSessions } from './input-site-session.mjs';
import { captureGenericActionPage } from './generic-action-observer.mjs';
import { executeGenericAction,genericActionMaterialTarget } from './generic-action-executor.mjs';
import { verifyGenericRequest } from './generic-request-validator.mjs';
import { genericReadbackExpectation,verifyGenericReadback } from './generic-action-readback.mjs';
import { inspectGenericCompletion } from './generic-action-completion.mjs';
import { createGenericCoverage,genericCoverageSaveReady } from './generic-action-coverage.mjs';
import { genericSaveRecoveryFeedback,genericForwardNeedsComparison,genericAvailableObservation,genericOptionalDraftReady } from './generic-save-recovery.mjs';
import { genericStageReconsideration,genericStageObservation } from './generic-stage-recovery.mjs';
import { genericFileReconsideration,genericFileFocus } from './generic-file-reconsideration.mjs';
import {genericExistingChoiceReview,genericExistingChoiceFocus} from './generic-existing-choice-review.mjs';
import {genericEntryReconsideration} from './generic-entry-reconsideration.mjs';
import {allowGenericHumanWindows} from './generic-entry-navigation.mjs';
import {genericOptionProjections} from './generic-action-executor.mjs';
import {applyGenericUserInputs,discoverGenericChoiceOptions,genericNeedsInputItems} from './generic-user-input.mjs';
import { recallGenericUserInputs,rememberGenericUserInputs } from './generic-user-input-memory.mjs';
import { genericProgressHistory,genericProgressVersion,genericCompletedAction,genericClickProgress } from './generic-action-progress.mjs';
import { captureGenericSourceGroup,validateGenericSourceAllocation,sourceGroupCompletion,genericExhaustedAddControls,recordGenericSourceBinding } from './generic-source-group.mjs';
import { modelElements,actionHistory,executionState } from './generic-action-observation.mjs';
import {genericPreservedChoiceObservation} from './generic-preserved-choice.mjs';
import { createGenericFairyProtocol } from './generic-fairy-protocol.mjs';
import { createGenericMrsProtocol,genericMrsTarget } from './generic-mrs-protocol.mjs';
import { recoveredGenericMrsPhoto } from './generic-mrs-upload-recovery.mjs';
import {deliverGenericReceipt} from './generic-receipt-delivery.mjs';
import {currentMrsCompletionExpectations,appliedMrsReadbackExpectations} from './generic-mrs-selection-recheck.mjs';
import { verifyGenericMrsStepReadback } from './generic-mrs-readback.mjs';
import { captureManualBaseline,compareManualReturn } from './generic-manual-recheck.mjs';
import { createGenericActionPolicy,GENERIC_DRAFT,genericDigest,genericIrreversibleUrl,genericPlanDigest,genericRequire,validateGenericAction } from './generic-action-policy.mjs';

/** 모델에는 현재 원문 대신 존재 여부/해시를 보낸다. 후보를 임의로 잘라내지 않는다. */
export const genericModelElements=modelElements;

/**
 * 승인 시간(60분, ADR-0172)은 진행 중일 때 쓸 수 있는 한도다. 멈춘 채로 그 시간을 붙잡지 않는다.
 * 사람을 기다리는 구간(채용 사이트 로그인, 말풍선 입력)은 15분, 아무 진행 없는 상태는 5분이 지나면 멈추고 창을 보관한다.
 */
/** 지원서 진행에 쓰이는 단추 이름. 이 밖의 일반 단추는 입력을 시작한 화면에서 누르지 않는다. */
const GENERIC_ADDRESS_SEARCH=/(?:주소|우편\s*번호)\s*(?:찾기|검색|조회)|postcode|zip\s*code/i;
const GENERIC_PROGRESS_BUTTON=/저장|다음|이전|추가|삭제|제거|등록|검색|찾기|조회|첨부|업로드|파일|선택|직접\s*입력|적용|완료|닫기|취소|확인|수정|펼치|접기|더\s*보기|save|next|prev|back|add|remove|delete|search|find|upload|attach|file|browse|select|choose|apply|ok|close|cancel|done|continue|edit|more/i;
export const GENERIC_PERSON_WAIT_LIMIT_MS=15*60*1000;
export const GENERIC_STALL_LIMIT_MS=5*60*1000;

/**
 * 묶음 이름이 가리키는 저장 이력 구분(중앙 WebActionMaterialResolver.contextSection과 같은 기준에 학력을 더한 것).
 * 저장 구분이 없는 묶음(봉사·프로젝트·해외경험·외국어활용능력)은 'UNSAVED', 알 수 없으면 null.
 */
export function genericContextSection(context){
  const text=String(context??'');
  if(/봉사|프로젝트|해외|활용능력/.test(text))return 'UNSAVED';
  if(/자격|면허/.test(text))return '자격';
  if(/어학|외국어\s*시험/.test(text))return '어학';
  if(/수상|상훈|포상/.test(text))return '수상';
  if(/교육이수|교육사항|연수/.test(text))return '교육';
  if(/경력|직장/.test(text))return '경력';
  if(/활동/.test(text))return '활동';
  if(/학력|학교|대학/.test(text))return '학력';
  return null;
}

/** '추가' 단추를 관찰이 바뀌어도 같은 것으로 알아보는 열쇠(묶음 이름과 단추 이름). 칸 번호·화면 판은 넣지 않는다. */
export function genericAddControlKey(element){
  const clean=value=>String(value??'').replace(/\s+/g,' ').trim().slice(0,80);
  return clean(element?.context)+'|'+clean(element?.name);
}

/** 모델 호출 전 분량 검증 실패를 행동 실패나 모델 오답으로 바꾸지 않는다. */
export function genericActionFailureCode(error) {
  const code=error?.code??error?.message;
  if(code==='WEB_ACTION_MODEL_CONTEXT_EXCEEDED'||code==='MATERIAL_MODEL_CONTEXT_EXCEEDED')return 'PC_INPUT_MODEL_CONTEXT_EXCEEDED';
  if(code==='WEB_ACTION_TOKENIZER_UNAVAILABLE'||code==='MATERIAL_TOKENIZER_UNAVAILABLE')return 'PC_INPUT_TOKENIZER_UNAVAILABLE';
  if(code==='MATERIAL_REQUEST_TOO_LARGE')return 'PC_INPUT_MATERIAL_REQUEST_TOO_LARGE';
  if(code==='WEB_ACTION_MATERIAL_UNCERTAIN')return 'PC_INPUT_MATERIAL_UNCERTAIN';
  if(code==='WEB_ACTION_SOURCE_RECORD_UNCERTAIN')return 'PC_INPUT_SOURCE_RECORD_UNCERTAIN';
  if(code==='INPUT_JOB_STATE_CHANGED')return 'PC_INPUT_JOB_STATE_CHANGED';
  return /^PC_[A-Z_]{1,70}$/.test(code??'')?code:'PC_INPUT_ACTION_UNCONFIRMED';
}

function programValid(program,job,device) {
  genericRequire(program && program.id && program.ownerId===device.ownerId && program.deviceId===device.deviceId &&
    program.jobId===job.id && program.origin===new URL(job.applicationUrl).origin && Date.parse(program.expiresAt)>Date.now() &&
    program.inputAuthorized===true && program.submissionAuthorized===false && /^[a-f0-9]{64}$/.test(program.materialScopeHash) &&
    Array.isArray(program.allowedActions) && program.allowedActions.every(action=>['click','fill','select','check','upload','done','needs_user_input'].includes(action)) &&
    Number.isInteger(program.maxSteps)&&program.maxSteps>0&&program.maxSteps<=200,'PC_INPUT_PROGRAM_NOT_AUTHORIZED');
}

/** API 작업 주소는 유지하고, 같은 보호 원장의 미저장 MRS2 화면만 읽기 진입 주소로 사용한다. */
export function genericRecoveryEntryJob(job,program,source,device){
  if(!program.protocolRecoverySourceJobId)return job;
  genericRequire(source?.schema==='generic-action-job.v1'&&source.jobId===program.protocolRecoverySourceJobId&&source.jobId!==job.id&&
    source.ownerId===device.ownerId&&source.deviceId===device.deviceId&&program.ownerId===device.ownerId&&
    program.deviceId===device.deviceId&&program.jobId===job.id,'PC_GENERIC_RECOVERY_EVIDENCE_INVALID');
  if(program.origin!=='https://wins21.recruiter.co.kr'){
    genericRequire(source.protocol?.adapter==='fairy-step.v1'&&program.origin==='https://kimm.fairy.im','PC_GENERIC_RECOVERY_EVIDENCE_INVALID');
    return job;
  }
  const target=genericMrsTarget(source.protocol?.target?.pageUrl);
  genericRequire(source.protocol?.adapter==='mrs-step.v1'&&target?.step==='2'&&
    genericPlanDigest(target)===genericPlanDigest(source.protocol.target)&&new URL(job.applicationUrl).origin===program.origin&&
    new URL(target.pageUrl).origin===program.origin,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
  return {...job,applicationUrl:target.pageUrl};
}

/** 로그인 도우미가 같은 지원서 첫 화면을 반환한 경우에만 쓰기 없는 현재 단계 복귀를 허용한다. */
export async function confirmGenericRecoveryEntry(session,job,entryJob,check){
  if(entryJob===job)return;
  await check();const page=session.page,expected=genericMrsTarget(entryJob.applicationUrl);
  if(page.url()===entryJob.applicationUrl)return;
  const current=genericMrsTarget(page.url()),audit=()=>session.audit?.();
  genericRequire(expected?.step==='2'&&current?.step==='1'&&current.notice===expected.notice&&
    audit()?.readOnly===true&&audit()?.allowedWriteRequests===0,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
  const context=page.context(),guard=async route=>{
    const request=route.request();
    if(!['GET','HEAD','OPTIONS'].includes(request.method())||request.isNavigationRequest()&&request.frame()===page.mainFrame()&&
      (request.method()!=='GET'||request.url()!==entryJob.applicationUrl))return route.abort();
    return route.fallback();
  };
  await context.route('**/*',guard);
  try{
    await check();await page.goto(entryJob.applicationUrl,{waitUntil:'domcontentloaded',timeout:30000});await check();
    genericRequire(page.url()===entryJob.applicationUrl&&audit()?.readOnly===true&&audit()?.allowedWriteRequests===0,
      'PC_GENERIC_RECOVERY_TARGET_CHANGED');
  }finally{await context.unroute('**/*',guard);}
}

/** 기존 기기 인증을 사용하는 중앙 연결. 응답 속 inputAuthorized는 서버 조회 후에만 검사한다. */
export function genericActionTransport(client) {
  return {
    program:(device,job,signal)=>client.actionCall(device,job,'program',{programId:job.actionProgram?.id??null},signal),
    suggest:(device,job,body,signal)=>client.actionCall(device,job,'suggest',body,signal),
    authorize:(device,job,body,signal)=>client.actionCall(device,job,'authorize',body,signal),
    authorizeRequest:(device,job,body,signal)=>client.actionCall(device,job,'request-authorize',body,signal),
    protocolResponse:(device,job,body,signal)=>client.actionCall(device,job,'protocol-response',body,signal),
    recoveryEvidence:(device,job,body,signal)=>client.actionCall(device,job,'recovery-evidence',body,signal),
    resolve:(device,job,body,signal)=>client.actionCall(device,job,'resolve',body,signal),
    allocateSource:(device,job,body,signal)=>client.actionCall(device,job,'allocate-source',body,signal),
    receipt:(device,job,body,signal)=>client.actionCall(device,job,'receipt',body,signal),
    result:(device,job,body,signal)=>client.actionCall(device,job,'result',body,signal),
    resume:(device,job,body,signal)=>client.actionCall(device,job,'resume',body,signal),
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

export async function readySnapshot(page,context,signal,{timeoutMs=15000,stableMs=250}={}) {
  const deadline=Date.now()+timeoutMs;let revision=null,since=0;
  while(Date.now()<deadline){
    signal.throwIfAborted();let snapshot;
    try{snapshot=await captureGenericActionPage(page,context);}catch(error){if(error.code!=='PC_GENERIC_OBSERVATION_EMPTY')throw error;}
    if(snapshot){
      const actionable=[...snapshot.targets.values()].some(({meta,frameUrl})=>{
        if(meta.tag!=='a')return true;
        // SPA의 본문 바로가기만 나타난 골격 화면을 완성된 양식으로 보내지 않는다.
        if(!meta.href||meta.href.startsWith('#'))return false;
        try{const from=new URL(frameUrl),to=new URL(meta.href,from);from.hash='';to.hash='';
          return ['http:','https:'].includes(to.protocol)&&to.href!==from.href;}catch{return false;}
      });
      if(actionable&&snapshot.observation.pageRevision===revision && Date.now()-since>=stableMs)return snapshot;
      if(snapshot.observation.pageRevision!==revision){revision=snapshot.observation.pageRevision;since=Date.now();}
      await snapshot.close();
    }
    await wait(40,undefined,{signal});
  }
  throw new AgentError('PC_INPUT_FORM_NOT_READY');
}

/** 기존 PC 작업에 연결하는 공통 루프. 프로그램 승인이 없으면 제안도 실행도 시작하지 않는다. */
/**
 * 시험용 한 칸씩 진행(JOBIS_STEP_AUTOMATION=1). 모델이 고른 다음 동작을 알려 주고 사람이 확인할 때까지 실행하지 않는다.
 * 기다리는 동안 화면이 바뀌면 실행 직전 대조가 실패하므로, 확인 뒤에는 화면을 다시 읽고 같은 동작이 다시 나오면 바로 실행한다.
 * 다른 동작이 나오면 다시 멈추고 알려 준다. 평소에는 쓰지 않는다.
 */
async function genericStepGate({snapshot,proposal,sequence,signal,page}){
  globalThis.__jobisStepPage=page;
  const target=proposal.suggestion.element_ref?snapshot.targets.get(proposal.suggestion.element_ref):null;
  const key=[proposal.suggestion.action,target?.meta?.name??'',target?.meta?.context??''].join('|');
  if(globalThis.__jobisStepApproved===key){globalThis.__jobisStepApproved=null;return 'run';}
  globalThis.__jobisStepApproved=null;
  globalThis.__jobisStep={sequence,action:proposal.suggestion.action,name:target?.meta?.name??null,
    context:target?.meta?.context??null,tag:target?.meta?.tag??null,at:Date.now()};
  while(globalThis.__jobisStepGo!==sequence&&globalThis.__jobisStepGo!=='stop'){signal?.throwIfAborted();await new Promise(resolve=>setTimeout(resolve,300));}
  globalThis.__jobisStepApproved=key;
  return 'reobserve';
}

export async function runGenericActionJob({job,device,jobs,transport,store,openPage,openReadback,assertOwner,assertPreservationOwner,assertLocalPreservationOwner,assertPublicUrl,signal,
  notify=(_state,_message)=>{},allowLoopbackForTest=false,preserveSession,resumeState,interactionCheckpoint,userInput}) {
  genericRequire(job.executionMode==='generic-action.v1'&&job.ownerId===device.ownerId&&job.deviceId===device.deviceId&&
    job.state==='observing','PC_INPUT_JOB_INVALID');
  const controller=new AbortController(),abort=()=>controller.abort();
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  const localSignal=controller.signal,key='generic-job-'+job.id;
  const pageStack=[];
  // 진행 감시: 마지막으로 한 동작을 시작한 시각, 사람을 기다리는 중인지와 그 시작 시각.
  let lastProgress=Date.now(),waitingForPerson=false,personWaitStarted=0,stalled=false,waitTimedOut=false;
  let session=resumeState?.session,policy,snapshot,timer,lastAck=Date.now(),heartbeat=Promise.resolve(),journal=resumeState?.journal,
    sequence=resumeState?.sequence??0,coverage=resumeState?.coverage,program=resumeState?.program,protocol=resumeState?.protocol,preserved=false;
  let finishing=false;
  let unavailableFailure=null;
  const unavailable=code=>['PC_APP_SESSION_UNAVAILABLE','PC_INTERACTION_OWNER_UNAVAILABLE','PC_NETWORK_UNAVAILABLE'].includes(code);
  const transportUnavailable=error=>![401,403,409].includes(error?.status)&&
    !/(?:ACCOUNT_CHANGED|OWNER_CHANGED|SIGNIN_REQUIRED|LOGIN_EXPIRED|SESSION_EXPIRED|JOB_STOPPED|CANCEL)/.test(error?.code??error?.message??'')&&
    (unavailable(error?.code??error?.message)||[502,503,504].includes(error?.status));
  const stopHeartbeat=()=>{finishing=true;if(timer)clearInterval(timer);};
  let approvedMaterials=program?.approvedMaterials??[];
  const receipts=resumeState?.receipts??[],history=resumeState?.history??[],knownMaterials=resumeState?.knownMaterials??new Map();
  const check=async()=>{localSignal.throwIfAborted();
    if(unavailableFailure)throw unavailableFailure;
    try{await assertOwner();}catch(error){if(transportUnavailable(error))unavailableFailure=error;throw error;}
    genericRequire(Date.now()<Date.parse(job.expiresAt)&&Date.now()<Date.parse(device.expiresAt),'PC_INPUT_SESSION_EXPIRED');};
  const ping=()=>{
    const current=heartbeat.then(async()=>{if(finishing)return;await check();const state=await jobs.event(device,job,'heartbeat');
      if(finishing)return;
      genericRequire(state.id===job.id&&state.ownerId===device.ownerId&&state.deviceId===device.deviceId&&
        ['observing','waiting_auth','awaiting_approval','input_queued','applying'].includes(state.state),'PC_INPUT_JOB_STOPPED');lastAck=Date.now();});
    heartbeat=current.catch(()=>{});return current;
  };
  const persist=async phase=>{journal.phase=phase;journal.sequence=sequence;journal.receipts=receipts;await store.write(key,journal);};
  const acknowledgeReceipt=receipt=>deliverGenericReceipt({transport,device,job,program,receipt,journal,signal:localSignal,
    persist:()=>persist('receipt_delivery')});
  const preserve=async reason=>{
    const outage=!!unavailableFailure&&reason===genericActionFailureCode(unavailableFailure);
    // 승인 시간이 끝나면 중앙이 작업 상태를 먼저 바꿔 '상태 변경'으로 보일 수 있다. 만료 시각이 지났으면 같은 만료로 다뤄
    // 채우던 창을 닫지 않고 보관한다(2026-11-14 윈스: 2단계 입력 중 만료돼 채운 화면이 닫힘).
    const approvalExpired=(reason==='PC_INPUT_SESSION_EXPIRED'||reason==='PC_INPUT_JOB_STATE_CHANGED'&&Date.now()>=Date.parse(job.expiresAt))&&
      typeof assertPreservationOwner==='function';
    // 정책을 바꾸는 사이(로그인 직후 재개 준비 등)에 멈춰도 창을 닫지 않고 보관한다. 이 구간에는 차단을 걸지 않는다.
    // 닫힌 이전 정책의 route가 모든 요청을 막지 않도록 그대로 통과시키는 route를 위에 둔다
    // (2026-11-13 사용자 지시: 예상치 못한 화면에서 창을 내리지 말고, 차단 없이 분석·이어가기가 가능해야 한다).
    let fenced=false;
    if(!policy&&resumeState?.networkFenced!==true&&session&&!session.page?.isClosed?.()&&typeof preserveSession==='function'){
      try{await session.page.context().route('**/*',route=>route.continue());fenced=true;}catch{}
    }
    if(typeof preserveSession!=='function'||!session||(!policy&&!fenced&&resumeState?.networkFenced!==true)||!coverage||!journal||localSignal.aborted||
      !outage&&!approvalExpired&&reason!=='PC_GENERIC_COMMIT_OR_AUTH_BLOCKED'&&
      /PC_APP_|OWNER|ACCOUNT|SESSION_EXPIRED|JOB_STOPPED|AUTH|LOGIN|PROGRAM_CHANGED|SCOPE_CHANGED|CANCEL/.test(reason))return false;
    const bound=()=>genericRequire(typeof assertLocalPreservationOwner==='function'&&
      job.ownerId===device.ownerId&&job.deviceId===device.deviceId&&
      journal.ownerId===device.ownerId&&journal.deviceId===device.deviceId&&journal.jobId===job.id&&
      program.ownerId===device.ownerId&&program.deviceId===device.deviceId&&program.jobId===job.id&&
      journal.programId===program.id&&journal.programHash===genericDigest(program)&&
      Date.now()<Math.min(Date.parse(job.expiresAt),Date.parse(device.expiresAt),Date.parse(program.expiresAt)),
      'PC_GENERIC_PRESERVATION_BINDING_INVALID');
    try{
      if(outage){
        bound();
        await assertLocalPreservationOwner();
      }else if(approvalExpired){
        await assertPreservationOwner();
        genericRequire(Date.now()<Date.parse(device.expiresAt),'PC_SESSION_EXPIRED');
      }else await assertOwner();
      // 멈춘 뒤 보관한 창에서는 사람이 직접 저장·수정할 수 있어야 한다. 닫힌 정책의 route와 이동 검사 세션은 모든 요청을 막아
      // 사이트가 세션이 끝난 것처럼 보이므로(2026-11-13 윈스), 정책을 해제하고 그대로 통과시키는 route를 위에 둔다(사용자 지시: 차단하지 않음).
      // 회원 확인이 안 되는 연결 장애 때는 기존처럼 닫아 두고(다른 회원의 미저장 화면 보호), 그 밖의 중단에서만 푼다.
      if(outage){await policy?.close();
        // 이전 중단에서 열어 둔 통과 route가 남아 있을 수 있으므로, 연결 장애 보관에서는 차단 route를 맨 위에 둔다.
        await session.page.context().route('**/*',route=>route.abort()).catch(()=>{});}
      else{if(policy)await (policy.release?.()??policy.close()).catch(()=>{});
        await contextRedirectGuard(session.page.context())?.release();
        await session.page.context().route('**/*',route=>route.continue()).catch(()=>{});}
      await snapshot?.close();snapshot=null;
      if(outage){
        genericRequire(session.interactiveWindow?.supported===true&&typeof session.interactiveWindow.hide==='function',
          'PC_INTERACTION_WINDOW_UNAVAILABLE');
        await session.interactiveWindow.hide();
        await assertLocalPreservationOwner();
        bound();
      }
      preserved=await preserveSession({job,device,program,journal,sequence,receipts,history,knownMaterials,session,coverage,protocol,allowLoopbackForTest,networkFenced:true})===true;
      return preserved;
    }catch{return false;}
  };
  try {
    await check();
    genericRequire(!genericIrreversibleUrl(new URL(job.applicationUrl)),'PC_GENERIC_FINAL_SUBMIT_BLOCKED');
    const previous=await store.read(key);
    genericRequire(resumeState?resumeState.job===job&&resumeState.journal.pause?.state==='resuming'&&
      genericPlanDigest(previous)===genericPlanDigest(resumeState.journal):!previous,'PC_INPUT_RESTART_REQUIRES_REVIEW');
    try{program=await transport.program(device,job,localSignal);}catch(error){
      if(!resumeState&&[404,409,503].includes(error.status)){notify('awaiting_program_approval','공통 자동 입력의 자료·작업 범위 승인을 기다리고 있어요. 기존 내용은 바꾸지 않습니다.');return {status:'awaiting_program_approval',inputAuthorized:false};}throw error;
    }
    programValid(program,job,device);
    if(resumeState)genericRequire(genericPlanDigest(program)===genericPlanDigest(resumeState.program),'PC_INPUT_PROGRAM_CHANGED');
    // 첫 관찰/모델 호출 전에 실패해도 서버가 승인한 자료 분모를 잃지 않는다.
    approvedMaterials=program.approvedMaterials??[];
    const programHash=genericDigest(program);
    const checkProgram=async()=>{await check();const latest=await transport.program(device,job,localSignal);programValid(latest,job,device);
      genericRequire(genericDigest(latest)===programHash,'PC_INPUT_PROGRAM_CHANGED');};
    journal=resumeState?.journal??{schema:'generic-action-job.v1',ownerId:device.ownerId,deviceId:device.deviceId,jobId:job.id,programId:program.id,
      programHash,phase:'observing',sequence:0,actions:{},receipts:[],siteSessionId:program.siteSessionId??randomUUID()};
    sequence=resumeState?.sequence??0;
    coverage=resumeState?.coverage??createGenericCoverage();journal.coverage=coverage.state;
    await persist('observing');
    timer=setInterval(()=>{if(finishing)return;if(Date.now()-lastAck>50000){controller.abort();return;}
      // 사람을 기다리는 중이 아닌데 한 동작도 진행하지 못한 채 시간이 지나면 멈춘다(끝나지 않는 화면 읽기 등).
      if(!waitingForPerson&&Date.now()-lastProgress>GENERIC_STALL_LIMIT_MS){stalled=true;controller.abort();return;}
      // 진입 로그인 창처럼 대기 루프가 이 파일 밖에 있는 구간도 같은 한도를 적용한다.
      if(waitingForPerson&&Date.now()-personWaitStarted>GENERIC_PERSON_WAIT_LIMIT_MS+30000){waitTimedOut=true;controller.abort();return;}
      void ping().catch(async error=>{
      if(finishing)return;
      // 작업 승인 만료는 쓰기를 멈추지만, 로그인된 미저장 창까지 지우는 취소 신호는 보내지 않는다.
      // 진행 중인 동작도 다음 check에서 만료를 검사하고 읽기 전용 보존 경로로 들어간다.
      if(transportUnavailable(error)){
        unavailableFailure=error;stopHeartbeat();
        await policy?.close().catch(()=>{});
        await session?.interactiveWindow?.hide?.().catch(()=>{});
      }else if(error?.message==='PC_INPUT_SESSION_EXPIRED')stopHeartbeat();else controller.abort();
    });},10000);
    const authChanged=async required=>{await check();
      if(required&&!waitingForPerson)personWaitStarted=Date.now();
      waitingForPerson=!!required;if(!required)lastProgress=Date.now();
      await jobs.event(device,job,required?'auth-required':'auth-resumed');
      notify(required?'waiting_auth':'observing',required?'열린 채용 사이트 로그인 창에서 로그인해 주세요.':'로그인을 확인했어요. 자동 입력을 이어갑니다.');};
    const recoverySource=program.protocolRecoverySourceJobId?
      await store.read('generic-job-'+program.protocolRecoverySourceJobId):undefined;
    const entryJob=genericRecoveryEntryJob(job,program,recoverySource,device);
    session=resumeState?.session??await openPage(entryJob,localSignal,authChanged);
    await confirmGenericRecoveryEntry(session,job,entryJob,checkProgram);
    const context={allowedOrigin:program.origin,ownerId:device.ownerId,jobId:job.id,siteSessionId:journal.siteSessionId,
      allowLoopbackForTest,assertCurrent:check};
    let proposal,request;
    const installRuntime=async()=>{
    context.protocol=await createGenericFairyProtocol({page:session.page,journal,persist,assertCurrent:check,assertPublicUrl,
      recoverySource,program,device,checkRecovery:async recovery=>{await checkProgram();
        genericRequire(typeof transport.recoveryEvidence==='function','PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
        return transport.recoveryEvidence(device,job,{programId:program.id,siteSessionId:journal.siteSessionId,recovery},localSignal);},
      registerResponse:async({plan,...response})=>{await checkProgram();return transport.protocolResponse(device,job,
        {programId:program.id,operationId:plan.operationId,sequence,siteSessionId:journal.siteSessionId,
          observationHash:proposal.observationHash,pageRevision:plan.pageRevision,...response},localSignal);}})
      ??await createGenericMrsProtocol({page:session.page,journal,persist,assertCurrent:check,assertPublicUrl,
        recoverySource,program,device,checkRecovery:async recovery=>{await checkProgram();
          genericRequire(typeof transport.recoveryEvidence==='function','PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
          return transport.recoveryEvidence(device,job,{programId:program.id,siteSessionId:journal.siteSessionId,recovery},localSignal);},
        recoverPhoto:args=>recoveredGenericMrsPhoto({store,device,job,...args})});
    protocol=context.protocol;
    genericRequire(!program.protocolRecoverySourceJobId||protocol?.state.recovery?.accepted,'PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
    if(protocol?.state.recovery)notify('protocol_recovery_prepared',protocol.adapter==='mrs-step.v1'?
      '이전 승인 기록과 서버 값을 대조했어요. 저장되지 않은 칸만 복구하고 이미 전송한 파일은 기존 참조를 연결합니다.':
      '이전 승인으로 확인한 값과 업로드 참조를 임시저장 본문에 복구할 준비가 됐어요. 화면 재입력·파일 재전송 없이 남은 항목만 진행합니다.');
    await policy?.close();
    policy=await createGenericActionPolicy({context:session.page.context(),page:session.page,allowedOrigin:program.origin,
      allowEntryNavigation:()=>coverage.summary().observedFields===0&&receipts.every(row=>row.action==='click'&&
        !row.materialRef&&!row.saveRequested&&row.status==='action_dispatched'&&row.network?.writeRequests===0),
      allowLoopbackForTest,assertPublicUrl,assertCurrent:check,
      readOrigins:[...new Set([...(allowLoopbackForTest?[]:inputReadOrigins(program.origin)),...(context.protocol?.readOrigins??[])])],
      verifyRequest:async args=>await context.protocol?.verifyRequest(args)??verifyGenericRequest(args),
      protocolOwnsRequest:request=>context.protocol?.ownsRequest?.(request)===true,
      dispatchAuthorized:context.protocol?.dispatchAuthorized,dispatchSessionMaintenance:context.protocol?.dispatchSessionMaintenance,allowProtocolRead:context.protocol?.allowProtocolRead,
      allowRecoveryRead:context.protocol?.allowRecoveryRead,
      entryAuthenticationRequired:(target)=>inputAuthenticationRequired(target??session.page,program.origin),
      authorizeRequest:async({leaseId,plan,...verified})=>{await checkProgram();return transport.authorizeRequest(device,job,
        {programId:program.id,leaseId,operationId:plan.operationId,sequence,siteSessionId:journal.siteSessionId,
          observationHash:proposal.observationHash,pageRevision:plan.pageRevision,...verified},localSignal);},
      authorize:async plan=>{await checkProgram();return transport.authorize(device,job,{programId:program.id,
        observationHash:proposal.observationHash,sequence,siteSessionId:journal.siteSessionId,requestSha256:genericPlanDigest(plan),plan},localSignal);}});
    };
    await installRuntime();
    await protocol?.restoreRecovery?.();
    const actionJournal={
      async begin(plan){const prior=journal.actions[plan.operationId];if(prior)return prior.status==='completed'?prior:{status:'uncertain'};
        genericRequire(!Object.values(journal.actions).some(item=>item.status==='uncertain'),'PC_INPUT_RESTART_REQUIRES_REVIEW');
        journal.actions[plan.operationId]={status:'uncertain',requestSha256:plan.requestSha256};await persist('action_started');
        return {status:'reserved',fresh:true};},
      async complete(receipt){journal.actions[receipt.operationId]={status:'completed',receipt};
        if(!receipts.some(prior=>prior.operationId===receipt.operationId))receipts.push(receipt);
        await persist(receipt.status==='needs_review'?'needs_review':'action_verified');},
    };
    const handoff=async()=>{
      if(!interactionCheckpoint)return false;
      // 사람이 창을 넘겨받아 직접 고치는 동안은 진행 없음으로 보지 않는다. 넘겨받지 않으면 바로 돌아온다.
      // 직접 고치는 시간에는 대기 한도를 걸지 않는다(사람이 작업 중이므로 끊지 않는다).
      const idleBefore=waitingForPerson,startedBefore=personWaitStarted;waitingForPerson=true;personWaitStarted=Number.MAX_SAFE_INTEGER;
      try{return await handoffCheckpoint();}finally{waitingForPerson=idleBefore;personWaitStarted=startedBefore;lastProgress=Date.now();}
    };
    const handoffCheckpoint=async()=>{
      let before;
      const result=await interactionCheckpoint({
        signal:localSignal,assertCurrent:check,
        beforeYield:async()=>{
          await checkProgram();
          genericRequire(!receipts.some(row=>row.saveRequested),'PC_GENERIC_MANUAL_SAVE_REQUIRES_RECHECK');
          genericRequire(!Object.values(journal.actions).some(row=>row.status!=='completed'||row.receipt?.status==='needs_review'),
            'PC_GENERIC_MANUAL_ACTION_UNCONFIRMED');
          genericRequire(receipts.every(row=>(journal.acknowledgedOperations??[]).includes(row.operationId)),
            'PC_GENERIC_MANUAL_ACK_UNCONFIRMED');
          await snapshot?.close();snapshot=null;
          before=await captureManualBaseline({page:session.page,context,coverage,sequence});
          await persist('manual_control');
        },
        afterReturn:async()=>{
          await checkProgram();
          const result=await compareManualReturn({page:session.page,context,coverage,sequence,before});
          journal.manualReturns??=[];journal.manualReturns.push(result.evidence);
          delete journal.pendingResumeRevision;delete journal.pendingSaveRecoveryRevision;
          if(result.resumeAllowed)history.push(JSON.stringify({event:'manual_return',result:'reobserve_current_values',
            instruction:'Preserve user values. Resolve against approved materials without overwriting. Previous element refs and proposals were discarded.'}));
          await persist(result.resumeAllowed?'manual_reobserved':'manual_changes_need_review');
          return {resumeAllowed:result.resumeAllowed};
        },
      });
      return result?.yielded===true;
    };
    for(let step=sequence;step<program.maxSteps;step++) {
      lastProgress=Date.now();
      // 새 창이 닫히면(사이트가 할 일을 마치고 닫은 경우) 그 창을 연 이전 창으로 돌아가 이어서 한다.
      if(session.page.isClosed()&&pageStack.length){
        await snapshot?.close();snapshot=null;
        session.page=pageStack.pop();await session.page.bringToFront().catch(()=>{});
        await checkProgram();await installRuntime();
        history.push(JSON.stringify({event:'popup_closed_returned',instruction:'The new window closed; continue on the previous window. Reobserve before acting.'}));
        await persist('observing');
      }
      // 새 창에서 로그인·본인 확인·약관 동의가 필요하면 그 창에서 사람이 직접 마칠 때까지 기다린다. 대신 입력하거나 동의하지 않는다.
      if(pageStack.length&&!session.page.isClosed()&&await inputAuthenticationRequired(session.page,program.origin).catch(()=>false)){
        await snapshot?.close();snapshot=null;await authChanged(true);
        // 사람이 로그인하는 동안 모델은 아무 동작도 하지 않는다. 이 구간에는 최종 제출 주소만 막고
        // 사람의 로그인 요청은 보낸다(2026-11-13 사용자 결정). 동작 중 막혔던 로그인 화면 준비 요청을 위해 한 번 새로 고친다.
        await policy?.release();policy=null;
        const humanAuth=async route=>{let url=null;try{url=new URL(route.request().url());}catch{}
          if(!url||genericIrreversibleUrl(url))return route.abort();
          return contextRedirectGuard(session.page.context())?.continueRequest(route).catch(()=>route.abort().catch(()=>{}))??route.continue();};
        const authContext=session.page.context();
        // 사람이 이 창에서 직접 연 새 탭은 닫지 않고, 대기가 끝나면 그 탭에서 이어간다.
        const authPage=session.page,humanOpened=[];const onHumanPage=opened=>{if(opened!==authPage)humanOpened.push(opened);};
        authContext.on('page',onHumanPage);allowGenericHumanWindows(authContext,true);
        await authContext.route('**/*',humanAuth);
        try{
          await session.page.reload({waitUntil:'domcontentloaded',timeout:30000}).catch(()=>{});
          // 로그인한 창이 아니라 사람이 연 새 탭에서 이어갈 수도 있다. 그 탭이 열리면 원래 창의 로그인 확인은 멈춘다.
          const waitStarted=Date.now();waitingForPerson=true;personWaitStarted=waitStarted;
          while(!session.page.isClosed()&&!humanOpened.some(opened=>!opened.isClosed())&&
              await inputAuthenticationRequired(session.page,program.origin).catch(()=>false)){
            // 서버는 로그인 대기(waiting_auth) 중의 실행 프로그램 조회를 INPUT_JOB_STATE_CHANGED로 거절한다.
            // 대기 중에는 회원·만료만 확인하고(작업 상태는 heartbeat가 확인), 프로그램은 재개 뒤에 확인한다(2026-11-13 윈스 단계 시험).
            await check();genericRequire(Date.now()-waitStarted<GENERIC_PERSON_WAIT_LIMIT_MS,'PC_INPUT_WAIT_TIMEOUT');
            await new Promise(resolve=>setTimeout(resolve,2000));}
        }finally{waitingForPerson=false;lastProgress=Date.now();authContext.off('page',onHumanPage);allowGenericHumanWindows(authContext,false);}
        // 사람이 연 탭은 닫지 않는다. 가장 나중에 연, 아직 열린 탭을 작업 창으로 이어받는다(2026-11-13 사용자 결정: 탭 수·여는 창·출처 제한 없음).
        const humanTab=humanOpened.filter(opened=>!opened.isClosed()).at(-1);
        if(humanTab){
          await humanTab.waitForLoadState('domcontentloaded',{timeout:30000}).catch(()=>{});
          if(!humanTab.isClosed()){pageStack.push(session.page);session.page=humanTab;await session.page.bringToFront().catch(()=>{});}
        }
        // 닫힌 이전 정책의 route는 모든 요청을 막는다. 새 정책이 설치될 때까지 로그인 route를 유지해야
        // 재개 준비(지원서 단계 조회 등)가 막히지 않는다(2026-11-13 윈스: resume/step1 조회 차단으로 중단).
        try{await authChanged(false);await checkProgram();
          if(!session.page.isClosed())await installRuntime();
        }finally{await authContext.unroute('**/*',humanAuth).catch(()=>{});}
        history.push(JSON.stringify({event:'popup_auth_completed',instruction:'The person finished login in the new window. Reobserve before acting.'}));
        continue;
      }
      await checkProgram();
      await handoff();
      if(await inputAuthenticationRequired(session.page,program.origin)) {
        genericRequire(coverage.summary().observedFields===0&&receipts.length>0&&receipts.every(row=>row.action==='click'&&
          !row.materialRef&&!row.saveRequested&&row.status==='action_dispatched'&&row.network?.writeRequests===0&&
          (journal.acknowledgedOperations??[]).includes(row.operationId)),'PC_LOGIN_EXPIRED');
        genericRequire((journal.entryAuthCount??0)<2,'PC_LOGIN_EXPIRED');
        await snapshot?.close();snapshot=null;await policy.close();policy=null;
        journal.entryAuthCount=(journal.entryAuthCount??0)+1;await persist('waiting_auth');
        // 도달한 로그인 창의 세션만 인증 도우미에 넘긴다. 인증 후에는 중앙이 승인한 공고 주소에서 재관찰한다.
        session=await openPage(entryJob,localSignal,authChanged,session);
        await confirmGenericRecoveryEntry(session,job,entryJob,checkProgram);
        await checkProgram();await installRuntime();
        history.push(JSON.stringify({event:'entry_auth_completed',instruction:'Reobserve the approved posting. Keep confirmed actions; do not enter authentication fields as profile data.'}));
        await persist('observing');
      }
      // 규약이 스스로 고르거나(잘 알려진 주소의 URL 종류) 사용자에게 물어야 하는 선택 항목. 화면을 바꿀 수 있으므로 관찰보다 먼저 한다.
      const protocolNeeds=userInput?.take?await protocol?.pendingChoices?.().catch(()=>[])??[]:[];
      snapshot=await readySnapshot(session.page,context,localSignal);snapshot.protocolNeeds=protocolNeeds;
      sequence++;
      await coverage.observe(snapshot,sequence);
      if(process.env.JOBIS_DEBUG_PAGE==='1')globalThis.__jobisStepPage=session.page; // 시험 전용 진단 손잡이
      // 사용자가 앱 입력창에서 준 값을 해당 칸에 넣고 '사용자 입력'으로 표시한다. 승인 원문이 아니므로 영수증을 만들지 않는다.
      const provided=userInput?.take?.()??[];
      if(provided.length){
        const askedItems=genericNeedsInputItems(snapshot,coverage);
        await applyGenericUserInputs({page:session.page,snapshot,coverage,inputs:provided,signal:localSignal,protocol});
        // 실제로 칸에 들어간 답만 이 PC에 기억한다. 다음에 같은 이름의 칸이 나오면 묻기 전에 먼저 넣는다.
        await rememberGenericUserInputs({store,ownerId:device.ownerId,items:askedItems,inputs:provided,
          filledKeys:coverage.currentFields(snapshot).filter(field=>field.status==='user_filled').map(field=>field.fieldKey)}).catch(()=>{});
        history.push(JSON.stringify({event:'user_input_applied',count:provided.length,instruction:'The person entered values for fields that needed confirmation. Do not change those fields. Reobserve and continue with other fields.'}));
        await persist('user_input_applied');await snapshot.close();snapshot=null;continue;
      }
      // 눌러야 선택지가 보이는 선택 칸은 묻기 전에 한 번 열어 선택지를 읽어 둔다. 화면을 건드렸으므로 다시 읽는다.
      if(userInput?.take&&await discoverGenericChoiceOptions({page:session.page,snapshot,coverage,signal:localSignal}).catch(()=>0)){
        await snapshot.close();snapshot=null;continue;}
      const needsInput=genericNeedsInputItems(snapshot,coverage);
      if(userInput?.take&&needsInput.length){
        journal.recalledInputs??=[];
        const recalled=await recallGenericUserInputs({store,ownerId:device.ownerId,items:needsInput,tried:journal.recalledInputs}).catch(()=>[]);
        if(recalled.length){
          journal.recalledInputs.push(...recalled.map(row=>row.fieldKey));
          const applied=await applyGenericUserInputs({page:session.page,snapshot,coverage,inputs:recalled,signal:localSignal,protocol});
          if(applied){
            // 기억한 값으로 조용히 채우지 않는다. 다람쥐 말풍선으로 어떤 칸을 넣었는지 알린다(칸 이름만, 값은 보내지 않음).
            const filledNow=new Set(coverage.currentFields(snapshot).filter(field=>field.status==='user_filled').map(field=>field.fieldKey));
            userInput?.notice?.(needsInput.filter(item=>filledNow.has(item.fieldKey)&&recalled.some(row=>row.fieldKey===item.fieldKey)).map(item=>item.label));
            history.push(JSON.stringify({event:'user_input_applied',count:applied,instruction:'Values the person gave earlier for the same fields were entered. Do not change those fields. Reobserve and continue with other fields.'}));
            await persist('user_input_recalled');await snapshot.close();snapshot=null;continue;
          }
        }
      }
      userInput?.report?.(needsInput);
      // 자료가 없어 비워 둔 선택 칸은 묻지 않지만, 새로 생기면 칸 이름을 다람쥐로 알린다(값 없음). 놓친 자료가 있으면 사람이 볼 수 있다.
      {const skipped=coverage.currentFields(snapshot).filter(field=>field.status==='unavailable'&&!field.required).map(field=>field.label);
        journal.skippedNotified??=[];const fresh=skipped.filter(label=>!journal.skippedNotified.includes(label));
        if(fresh.length){journal.skippedNotified.push(...fresh);userInput?.skipped?.(fresh);}}
      const observation=snapshot.observation;
      // 연장 제어를 누른 다음 관찰에서, 사이트가 새로 발급한 인증·만료 시각을 그대로 보호 저장소에 반영한다. 시각을 만들거나 늘리지 않는다.
      if(journal.sessionExtensionClicked){
        delete journal.sessionExtensionClicked;
        try{await new InputSiteSessions(store).save(device,job.applicationUrl,await captureInputState(session.page,inputSessionPolicy(job.applicationUrl)));
          journal.sessionExtensionsSaved=(journal.sessionExtensionsSaved??0)+1;}catch{}
      }
      const deferredRefs=coverage.currentFields(snapshot).filter(field=>(!field.required||!!userInput?.take)&&
        ['ambiguous','unavailable'].includes(field.status)&&!coverage.identityAmbiguous(snapshot,field.elementRef)&&
        (journal.optionalNoMaterial??[]).some(row=>row.fieldKey===field.fieldKey&&
          ['WEB_ACTION_MATERIAL_MISSING','WEB_ACTION_MATERIAL_UNCERTAIN'].includes(row.reason))).map(field=>field.elementRef);
      const rejectedOptions=coverage.currentFields(snapshot).filter(field=>!coverage.identityAmbiguous(snapshot,field.elementRef))
        .flatMap(field=>(journal.optionReconsiderations??[]).filter(row=>row.fieldKey===field.fieldKey&&row.stateSha256)
          .map(row=>({ref:field.elementRef,stateSha256:row.stateSha256})));
      const exhaustedAdds=await genericExhaustedAddControls(snapshot,coverage,journal);
      exhaustedAdds.push(...(protocol?.exhaustedAddControls?.(snapshot,approvedMaterials,journal.acknowledgedOperations??[])??[]));
      // 사이트가 파생해 채운 칸은 미확정 선택 항목으로 남기고 판단 후보에서 뺀다. 값은 저장 본문 검사에서 목록 값과 대조한다.
      const derivedRefs=[];
      for(const [ref,target] of snapshot.targets){
        if(!protocol?.siteDerivedField?.(target))continue;
        const derived=coverage.field(snapshot,ref);if(!derived||derived.required)continue;
        derivedRefs.push(ref);
        coverage.resolution(snapshot,ref,Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'}));
        journal.optionalNoMaterial??=[];
        if(!journal.optionalNoMaterial.some(row=>row.fieldKey===derived.fieldKey))journal.optionalNoMaterial.push({fieldKey:derived.fieldKey,
          elementRef:derived.elementRef,sequence,writeDispatched:false,reason:'WEB_ACTION_MATERIAL_UNCERTAIN',cause:'SITE_DERIVED_VALUE'});
      }
      // 저장할 승인 입력이 없다고 알린 뒤에는 임시저장 제어를 판단 후보에서 뺀다. 입력이 생기면 다시 보인다.
      const emptySaveUrl=session.page.url();
      const hideEmptySave=!!protocol?.nothingToSave?.()&&(journal.emptySaveNotices??[]).some(row=>row.pageUrl===emptySaveUrl);
      // 사람이 직접 채운 칸은 다시 고르지 않는다.
      const userFilledRefs=coverage.currentFields(snapshot).filter(field=>field.status==='user_filled').map(field=>field.elementRef);
      // 지원서 밖으로 나가는 링크라 누르지 않은 것은 다시 보여 주지 않는다. 알려 줘도 모델이 같은 링크를 되풀이해 골라 작업이 멈췄다
      // (2026-11-14 그리팅: 화면 아래 'Greeting' 링크를 세 번 고름). 입력 칸·단추는 숨기지 않는다.
      const formStarted=coverage.currentFields(snapshot).some(field=>field.status==='confirmed');
      const skippedLinks=new Set((journal.skippedControls??[]).filter(row=>row.reason==='PC_GENERIC_LINK_ORIGIN_CHANGED').map(row=>row.name));
      const availableObservation=genericAvailableObservation({...observation,elements:observation.elements.filter(e=>!exhaustedAdds.includes(e.ref)&&!derivedRefs.includes(e.ref)&&!userFilledRefs.includes(e.ref)&&
        !(e.tag==='a'&&skippedLinks.has(String(e.name??'').slice(0,60)))&&
        !(e.tag==='button'&&(journal.plainButtonRejections??[]).some(row=>row.name===String(e.name??'').slice(0,60)&&row.pageUrl===session.page.url()))&&
        // 이 화면에서 승인 값을 하나라도 넣은 뒤에는 다른 화면으로 가는 링크(상단 메뉴·내려받기 등)를 보여 주지 않는다.
        // 넣을 것이 떨어진 모델이 '채용 안내' 같은 메뉴 링크를 눌러 지원서를 벗어나려 했다(2026-11-14 그리팅). 저장·다음·이전 이름의 링크는 남긴다.
        !(e.tag==='a'&&formStarted&&!GENERIC_DRAFT.test(e.name??'')&&!/^(?:다음|다음 단계|이전|next|continue|previous|back)$/i.test(String(e.name??'').trim()))&&
        // 승인 값이 들어가 확인된 글 칸·선택 칸은 다시 보여 주지 않는다. 한 번 눌러 본 뒤에야 숨기면, 넣을 것이 떨어진 모델이 채운 칸을 하나씩
        // 눌러 보느라 끝내지 못하고 거절 한도에서 작업이 끝났다(2026-11-16 그리팅 다우데이타: 56칸을 채운 뒤 178번째 판단에서 종료).
        // 사이트 규약에 묶인 칸과 라디오·체크는 그대로 둔다(규약의 재확인·기존 선택 보존이 쓴다).
        !(!!userInput?.take&&e.valuePresent===true&&!snapshot.targets.get(e.ref)?.protocolBinding&&
          (['input','textarea','select'].includes(e.tag)||['combobox','textbox'].includes(e.role))&&!['radio','checkbox','file'].includes(e.type)&&
          !['radio','checkbox','switch'].includes(e.role)&&coverage.field(snapshot,e.ref)?.status==='confirmed')&&
        // 이미 채웠는데 누르기만 하려던 글 칸도 다시 보여 주지 않는다.
        !((journal.textClickRejections??[]).length&&(()=>{const field=coverage.field(snapshot,e.ref);
          // 채우지 않은 글 칸도 세 번 눌렀으면 보여 주지 않는다. 알려 줘도 넣기 대신 누르기만 되풀이해 작업 전체가 끝났다(2026-11-15 그리팅 GS ITM '지원 경로').
          // 필수 칸이면 끝에서 사용자에게 묻는다.
          return !!field&&journal.textClickRejections.some(row=>row.fieldKey===field.fieldKey)&&(field.status==='confirmed'||
            journal.textClickRejections.filter(row=>row.fieldKey===field.fieldKey).length>=3);})())&&
        // 넣을 이력이 없는 묶음의 '추가' 단추는 처음부터 보여 주지 않는다. 고른 뒤에 거절하면 모델이 묶음마다 두 번씩 눌러 보느라 남은 판단을
        // 다 쓰고 한도에서 끝났다(2026-11-16 그리팅 다우데이타: 칸을 다 채운 뒤 150~200번째 판단을 '항목 추가' 거절로 씀). 기준은 고른 뒤의 거절과 같다.
        !((e.tag==='button'||e.role==='button')&&!protocol?.cappedRecordAdds&&/추가|^\+$|\badd\b/i.test(e.name??'')&&!/파일|첨부|file|attach/i.test(e.name??'')&&(()=>{
          if(/^(?:전공|복수전공|부전공)\s*추가$/.test(String(e.name??'').trim()))return true;
          const section=genericContextSection(String(e.context??'')+' '+String(e.name??''));
          if(section==='UNSAVED')return true;
          if(!section)return false;
          const records=new Set(approvedMaterials.filter(item=>item.kind==='profile'&&item.sourceRecordRef&&typeof item.label==='string'&&
            item.label.startsWith(section+' · ')).map(item=>item.sourceRecordRef));
          const key=String(e.context??'').replace(/\s+/g,' ').trim().slice(0,80)||'(이름 없음)';
          return (journal.recordAddsAllowed??[]).filter(row=>row.pageUrl===session.page.url()&&row.key===key).length>=Math.max(0,records.size-1);})())&&
        // 값을 넣기 시작한 뒤에는 최종 제출 단추를 보여 주지 않는다. 이 작업은 제출하지 않으며(제출 권한 없음), 보이면 넣을 것이 떨어진 모델이 고른다.
        !(formStarted&&(e.tag==='button'||e.role==='button'||e.type==='submit')&&/^(?:최종\s*)?제출(?:하기)?$|^지원서\s*제출(?:하기)?$|^최종\s*지원(?:하기)?$/.test(String(e.name??'').trim()))&&
        // 달력 단추 둘로 받는 기간의 종료일은 시작일이 들어간 뒤에만 보여 준다. 종료일을 먼저 넣으면 사이트가 시작일 달력의 이전 해 이동을 막아
        // 시작일을 사람도 넣을 수 없게 된다(2026-11-16 그리팅 다우데이타 근무기간: 종료만 들어가고 시작일은 답해도 들어가지 않음).
        !snapshot.targets.get(e.ref)?.meta?.calendarEndBlocked&&
        // 고르기 대신 누르기만 세 번 한 선택 칸도 다시 보여 주지 않는다(확인 필요로 남아 사용자에게 묻는다).
        !((journal.comboboxClickRejections??[]).length&&(()=>{const field=coverage.field(snapshot,e.ref);
          return !!field&&journal.comboboxClickRejections.filter(row=>row.fieldKey===field.fieldKey).length>=3;})())&&
        // 두 번 눌러도 달라지지 않아 거절한 요소도 다시 보여 주지 않는다.
        !((journal.noProgressClickRejections??[]).length&&journal.noProgressClickRejections.some(row=>row.targetSha256===genericDigest(e)))&&
        // 더 넣을 이력이 없어 두 번 거절한 '추가' 단추도 다시 보여 주지 않는다(묶음 이름과 단추 이름으로 알아본다. 화면이 바뀌면 칸 번호가 달라진다).
        // 알려 줘도 모델이 같은 단추를 되풀이해 골라 작업이 끝났다
        // (2026-11-15 그리팅 AXA: 필수 답을 받은 뒤 '항목 추가'를 되풀이해 97번째 판단에서 종료).
        !((journal.recordAddRejections??[]).length&&(e.tag==='button'||e.role==='button'||e.tag==='a')&&
          journal.recordAddRejections.filter(row=>row.controlKey&&row.controlKey===genericAddControlKey(e)).length>=2)&&
        // 자료가 맞지 않아 그대로 두기로 한 칸도 다시 보여 주지 않는다. 알려 줘도 모델이 같은 칸을 되풀이해 골라 작업이 끝났다
        // (2026-11-14 그리팅 다우데이타 '발급기관': 자격증을 고르면 사이트가 채우는 값이 저장한 값과 달라 세 번 고른 뒤 종료).
        !((journal.materialLeftAsIs??[]).length&&(()=>{const field=coverage.field(snapshot,e.ref);
          return !!field&&journal.materialLeftAsIs.some(row=>row.key===field.fieldKey);})())&&
        // 선택지를 두 번 찾지 못한 선택 칸도 다시 보여 주지 않는다. 사이트 검색 목록이 뜨지 않을 때 모델이 같은 칸만 되풀이해 고르다 한도에 걸려
        // 작업이 끝났다(2026-11-15 그리팅 다우데이타 대학교 학교명 일곱 번). 그 칸은 확인 필요로 남아 사용자에게 묻는다.
        !((journal.optionMismatchSkips??[]).length&&(()=>{const field=coverage.field(snapshot,e.ref);
          return !!field&&journal.optionMismatchSkips.filter(row=>row.fieldKey===field.fieldKey).length>=2;})())&&
        !(hideEmptySave&&(['button','a'].includes(e.tag)||e.role==='button')&&GENERIC_DRAFT.test(e.name??'')))},genericProgressVersion(coverage),
        // 다음 단계를 되돌린 이유(미검토·기존값 대조)가 모두 처리됐으면 다음 버튼을 다시 보여 준다. 보류 처리는 진행 판으로 세지 않기 때문이다.
        coverage.currentFields(snapshot).some(row=>['existing_unverified','unprocessed'].includes(row.status))?journal.saveRecoveries:
          (journal.saveRecoveries??[]).filter(row=>row.boundary!=='before_next_step'),deferredRefs,rejectedOptions,!!userInput?.take);
      const preservedChoices=await genericPreservedChoiceObservation(snapshot,availableObservation);
      const baseDecisionObservation=genericExistingChoiceFocus(genericFileFocus(genericStageObservation(preservedChoices,journal.stageReconsiderations),journal.pendingFileFocus,coverage.currentFields(snapshot)),journal.pendingChoiceFocus,coverage.currentFields(snapshot));
      // 사이트 기본 선택이 승인 원본과 다르다고 확인된 직후 한 번은 같은 선택 묶음의 다른 옵션만 보여 준다(기존 선택 보존 때문에 평소에는 숨겨진다). 어느 옵션이 맞는지는 정하지 않는다.
      const optionFocus=journal.pendingOptionFocus?observation.elements.filter(e=>{const b=snapshot.targets.get(e.ref)?.protocolBinding;
        if(b?.name!==journal.pendingOptionFocus.bindingName||!(b.option||b.basic&&(e.role==='radio'||e.type==='radio'))||e.checked===true||e.disabled)return false;
        // 이번 진행 판에서 이미 원문과 다르다고 거절된 선택지는 다시 보여 주지 않는다.
        const key=coverage.field(snapshot,e.ref)?.fieldKey,version=genericProgressVersion(coverage);
        return !(journal.optionReconsiderations??[]).some(row=>row.fieldKey===key&&row.progressVersion===version);}):[];
      // 진단: 다른 선택지를 보여 주려 했는데 후보가 없으면, 같은 묶음 라디오의 상태만 작업 기록에 남긴다(선택지 이름·상태, 개인정보 없음).
      if(journal.pendingOptionFocus&&!optionFocus.length)journal.optionFocusMiss={sequence,bindingName:journal.pendingOptionFocus.bindingName,
        elements:observation.elements.filter(e=>e.role==='radio'||e.type==='radio').map(e=>{const b=snapshot.targets.get(e.ref)?.protocolBinding;
          return {name:String(e.name??'').slice(0,20),binding:b?.name??null,basic:!!b?.basic,option:!!b?.option,checked:e.checked??null,disabled:!!e.disabled};}).slice(0,40),
        targets:[...snapshot.targets.values()].filter(t=>t.protocolBinding?.name===journal.pendingOptionFocus.bindingName).map(t=>({name:String(t.meta?.name??'').slice(0,20),role:t.meta?.role??null,state:t.meta?.state??null})).slice(0,12)};
      // 사이트 로그인 만료가 가까우면 한 번은 연장 제어만 보여 준다. 누르는 동작은 일반 행동과 같은 허가·검사를 거친다.
      const extensionRef=optionFocus.length?null:await protocol?.sessionExtensionRef?.(snapshot)??null;
      const extensionFocus=extensionRef?baseDecisionObservation.elements.filter(e=>e.ref===extensionRef&&!e.disabled):[];
      if(extensionFocus.length)history.push(JSON.stringify({event:'session_maintenance',ref:extensionRef,write_dispatched:false,
        instruction:'The site login session is about to expire. Click this observed session extension control once, then continue the form.'}));
      // 같은 추가 제어를 연달아 알렸는데도 누르지 않았으면 한 번은 그 추가 제어만 보여 준다. 누르는 동작은 일반 행동과 같은 허가·검사를 거친다.
      const addRefs=journal.pendingAddFocus&&!optionFocus.length&&!extensionFocus.length?
        protocol?.pendingRecordAdds?.(snapshot,approvedMaterials,baseDecisionObservation.elements)??[]:[];
      const addFocus=baseDecisionObservation.elements.filter(e=>addRefs.includes(e.ref)&&!e.disabled);
      // 이전·단계 탭을 거절한 직후 한 번은 다음 버튼만 보여 준다. 누르는 동작은 일반 행동과 같은 검사(미검토 칸·저장 대조)를 거친다.
      const nextFocus=journal.pendingNextFocus&&!optionFocus.length&&!extensionFocus.length&&!addFocus.length?
        baseDecisionObservation.elements.filter(e=>e.tag==='button'&&!e.disabled&&/^(?:다음|다음 단계)$/.test(String(e.name??'').trim())):[];
      delete journal.pendingNextFocus;
      // 다음 단계가 미검토 칸 때문에 되돌려졌으면, 그 칸들이 처리될 때까지 그 칸만 보여 준다. 값 선택과 보류 판단은 기존 경로가 한다.
      const reviewRefs=(journal.pendingReviewFocus?.pageUrl===session.page.url()?journal.pendingReviewFocus.refs:[])
        .filter(ref=>coverage.field(snapshot,ref)?.status==='unprocessed');
      const reviewFocus=optionFocus.length||extensionFocus.length||addFocus.length?[]:
        baseDecisionObservation.elements.filter(e=>reviewRefs.includes(e.ref)&&!e.disabled);
      if(!reviewFocus.length)delete journal.pendingReviewFocus;
      const decisionObservation=optionFocus.length?{...baseDecisionObservation,elements:optionFocus}:
        extensionFocus.length?{...baseDecisionObservation,elements:extensionFocus}:
        addFocus.length?{...baseDecisionObservation,elements:addFocus}:
        reviewFocus.length?{...baseDecisionObservation,elements:reviewFocus}:
        nextFocus.length===1?{...baseDecisionObservation,elements:nextFocus}:baseDecisionObservation;
      delete journal.pendingAddFocus;
      delete journal.pendingOptionFocus;
      delete journal.pendingFileFocus;
      delete journal.pendingChoiceFocus;
      journal.clickProgress=genericClickProgress(snapshot,journal.clickProgress);
      if(journal.pendingResumeRevision){
        genericRequire(observation.pageRevision===journal.pendingResumeRevision,'PC_GENERIC_RESUME_VALUE_CHANGED');
        delete journal.pendingResumeRevision;
      }
      if(journal.pendingSaveRecoveryRevision){
        genericRequire(observation.pageRevision===journal.pendingSaveRecoveryRevision,'PC_GENERIC_PAGE_CHANGED');
        delete journal.pendingSaveRecoveryRevision;
      }
      request={siteSessionId:journal.siteSessionId,pageOrigin:program.origin,pageRevision:observation.pageRevision,sequence,
        goal:protocol?.adapter==='mrs-step.v1'&&protocol.state.recovery
          ?'이 작업은 중단된 현재 학력 단계의 복구입니다. 이미 복구·검증된 값과 기존 첨부 참조를 보존하고 현재 화면의 임시저장 버튼으로 저장하세요. 새 학력·경력·파일을 추가하거나 다음 단계로 이동하지 마세요. 새로운 자료 처리는 저장·새 연결 재조회 이후의 별도 작업에서 합니다. 임시저장 버튼이 없거나 저장 여부가 불확실하면 확인 필요로 중단하세요. 최종 제출은 하지 마세요.'
          :'승인한 공고에서 지원서 작성 화면으로 이동한 다음, 저장된 이력·답변·파일을 원문 그대로 입력하고 임시저장까지 진행하세요. 다단계 양식은 현재 항목을 처리한 뒤 관찰된 다음 단계로 이동해 학력·경력·첨부·자소서까지 확인하세요. 기본정보 화면만 저장하고 전체 작업을 끝내지 마세요. 이미 저장된 값과 첨부는 반복하지 마세요. 현재 화면에 입력칸이 없으면 관찰한 지원서 작성·지원하기·지원서 수정 링크로 양식 화면을 먼저 여세요. 작성 화면을 여는 이동과 최종 제출은 구분하세요. 로그인·인증·새 동의가 필요한 화면에서는 사용자에게 요청하세요. 최종 제출은 하지 마세요.',
        history:[genericProgressHistory({coverage,snapshot,bindings:journal.sourceBindings,
          approvedMaterials:protocol?.remainingMaterials(approvedMaterials)??approvedMaterials,protocolRecovery:protocol?.recoverySummary?.(),receipts,
          expectations:journal.readbackExpectations,knownMaterials,acknowledged:journal.acknowledgedOperations,actionElements:decisionObservation.elements}),...history.slice(-3)],
        elements:genericModelElements(decisionObservation),executionState:executionState({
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
      try{proposal=await transport.suggest(device,job,request,localSignal);}
      catch(error){
        // 모델 서버나 통신이 잠깐 응답하지 못했다고 작업 전체를 끝내지 않는다(2026-11-14 다우데이타: 46번째 판단 한 번의 502로 66칸을 남기고 종료).
        // 아직 아무것도 쓰지 않은 판단 요청이므로, 기다렸다가 화면을 다시 읽고 새 순번으로 묻는다. 계속 실패하면 그때 멈춘다.
        const code=error?.code??error?.message,retries=(journal.providerRetries??=[]);
        if(!(['FORM_PROVIDER_UNAVAILABLE','PC_NETWORK_UNAVAILABLE'].includes(code)&&[0,502,503,504].includes(error?.status??0))||
          localSignal?.aborted||retries.length>=5)throw error;
        retries.push({sequence,code,writeDispatched:false});
        await persist('provider_retry_wait');await snapshot?.close();snapshot=null;
        await new Promise(resolve=>setTimeout(resolve,[5000,15000,30000,60000,60000][retries.length-1]));
        continue;
      }
      // 모델 응답을 기다리는 중 인계 요청이 왔다면 이전 ref/제안을 실행하지 않는다.
      if(await handoff()){step--;continue;}
      genericRequire(proposal.contractVersion==='web-action-suggestion.v1'&&proposal.jobId===job.id&&proposal.sequence===sequence&&
        proposal.siteSessionId===journal.siteSessionId&&proposal.pageRevision===observation.pageRevision&&
        /^[a-f0-9]{64}$/.test(proposal.observationHash)&&proposal.inputAuthorized===false&&proposal.submissionAuthorized===false,'PC_INPUT_ACTION_PROPOSAL_CHANGED');
      validateGenericAction(proposal.suggestion,decisionObservation);
      if(extensionFocus.length&&proposal.suggestion.action==='click'&&proposal.suggestion.element_ref===extensionRef)journal.sessionExtensionClicked=true;
      if(program.approvedMaterials)genericRequire(!proposal.approvedMaterials||
        genericPlanDigest(proposal.approvedMaterials)===genericPlanDigest(program.approvedMaterials),'PC_INPUT_MATERIAL_SCOPE_CHANGED');
      else approvedMaterials=proposal.approvedMaterials??approvedMaterials;
      genericRequire(program.allowedActions.includes(proposal.suggestion.action),'PC_INPUT_ACTION_OUT_OF_SCOPE');
      // 중단 제안에는 실행 영수증이 없다. 관찰과 검증된 응답을 함께 보존해
      // 모델 판단과 실행 실패를 구분한다. 원문 자료·기기 토큰은 기록하지 않는다.
      await store.write(observationKey,{schema:'generic-action-observation-record.v1',ownerId:device.ownerId,jobId:job.id,request,
        response:{observationHash:proposal.observationHash,modelRef:proposal.modelRef,
          suggestion:proposal.suggestion,approvedMaterialOrder:(proposal.approvedMaterials??approvedMaterials??[]).map(item=>item.materialRef)}});
      const chosen=observation.elements.find(element=>element.ref===proposal.suggestion.element_ref);
      // 필수 확인 항목이 남은 채 다음 단계·저장·완료로 가지 않는다. 사용자가 입력할 때까지 창을 그대로 두고 기다린다.
      // 저장 전 미완료 검사(PC_GENERIC_INCOMPLETE_FORM)보다 먼저 판단해야 기다릴 수 있다(2026-11-13 윈스 지원분야).
      // 파일 칸은 말풍선에서 줄 수 없으므로 기다리는 대상에서 뺀다(지원서 창에서 직접 올린다).
      {const pending=userInput?.take?genericNeedsInputItems(snapshot,coverage).filter(item=>item.required&&item.kind!=='file'):[];
        const proposedTarget=proposal.suggestion.element_ref?snapshot.targets.get(proposal.suggestion.element_ref):null;
        const leaving=['done','needs_user_input'].includes(proposal.suggestion.action)||proposal.suggestion.action==='click'&&
          (GENERIC_DRAFT.test(proposedTarget?.meta?.name??'')||/다음|next/i.test(proposedTarget?.meta?.name??''));
        // 모델이 아직 보지 않은 빈 칸을 남기고 끝내려 하면 사용자를 기다리기 전에 남은 칸부터 이어가게 한다. 진행이 없는데 다시 끝내려 하면
        // 그때 기다린다(2026-11-15 그리팅 다우데이타: 81번째 판단에서 41칸을 남기고 사용자 답을 기다림. 같은 양식이 다른 실행에서는 119번째까지 감).
        if(pending.length&&leaving&&['done','needs_user_input'].includes(proposal.suggestion.action)){
          const remaining=coverage.currentFields(snapshot).filter(field=>field.status==='unprocessed'&&field.kind!=='file'&&!coverage.identityAmbiguous(snapshot,field.elementRef)&&
            // 이번 판단에 보여 주지 않았던 칸도 센다. 파일 칸만 보여 주는 단계처럼 일부만 보여 준 판단에서 모델이 넘어가려 하면, 남은 칸 수십 개를 두고
            // 사용자 답을 기다렸고 답이 없으면 그대로 대기 시간이 끝났다(2026-11-16 그리팅 다우데이타: 미처리 34칸을 남기고 15분 대기 후 종료).
            availableObservation.elements.some(element=>element.ref===field.elementRef&&element.valuePresent===false&&element.type!=='file'));
          const version=genericProgressVersion(coverage);journal.earlyFinishNudges??=[];
          if(remaining.length&&journal.earlyFinishNudges.length<40&&!journal.earlyFinishNudges.some(row=>row.progressVersion===version&&row.remaining===remaining.length)){
            journal.earlyFinishNudges.push({sequence,progressVersion:version,remaining:remaining.length,writeDispatched:false});
            // 다음 판단에는 남은 칸만 보여 준다. 그 가운데 넣을 것이 없다고 한 선택 칸은 자료 없음으로 넘어가므로 같은 자리에서 맴돌지 않는다.
            journal.pendingReviewFocus={pageUrl:session.page.url(),refs:remaining.map(field=>field.elementRef)};
            history.push(JSON.stringify({event:'validation_feedback',result:'unreviewed_fields_remain',refs:remaining.slice(0,12).map(field=>field.elementRef),write_dispatched:false,
              instruction:'Do not finish yet. These empty fields have not been reviewed. Fill each one that has approved material, one at a time. The person will be asked for the others afterwards.'}));
            await persist('early_finish_reconsideration');await snapshot.close();snapshot=null;continue;
          }
        }
        if(pending.length&&leaving){
          notify('waiting_user_input','확인이 필요한 항목 '+pending.length+'개를 입력해 주세요: '+pending.map(item=>item.label).join(', '));
          await snapshot.close();snapshot=null;
          {const waitStarted=Date.now();waitingForPerson=true;personWaitStarted=waitStarted;
            try{while(!userInput.hasPending()){await check();
              genericRequire(Date.now()-waitStarted<GENERIC_PERSON_WAIT_LIMIT_MS,'PC_INPUT_WAIT_TIMEOUT');
              await new Promise(resolve=>setTimeout(resolve,2000));}}
            finally{waitingForPerson=false;lastProgress=Date.now();}}
          notify('applying','입력해 주신 값을 넣고 이어갑니다.');continue;
        }}
      const recoveryOnly=protocol?.adapter==='mrs-step.v1'&&!!protocol.state.recovery;
      genericRequire(!recoveryOnly||protocol.recoveryActionAllowed(proposal.suggestion,chosen),'PC_GENERIC_RECOVERY_USE_DRAFT_SAVE');
      const progressVersion=genericProgressVersion(coverage);
      const stageFeedback=!recoveryOnly&&program.allowedActions.includes('click')&&genericStageReconsideration({
        action:proposal.suggestion.action,chosen,observation:decisionObservation,
        attempts:journal.stageReconsiderations,remainingSteps:program.maxSteps-step-1});
      if(stageFeedback){
        journal.stageReconsiderations??=[];
        journal.stageReconsiderations.push({sequence,pageRevision:observation.pageRevision,writeDispatched:false});
        history.push(stageFeedback);await persist('stage_reconsideration_pending');
        await snapshot.close();snapshot=null;continue;
      }
      const entryFeedback=!recoveryOnly&&program.allowedActions.includes('click')&&genericEntryReconsideration({
        action:proposal.suggestion.action,observation,observedFields:coverage.summary().observedFields,receipts,
        attempts:journal.entryReconsiderations?.length??0,remainingSteps:program.maxSteps-step-1});
      if(entryFeedback){
        journal.entryReconsiderations??=[];
        journal.entryReconsiderations.push({sequence,pageRevision:observation.pageRevision,writeDispatched:false});
        history.push(entryFeedback);await persist('entry_reconsideration_pending');
        await snapshot.close();snapshot=null;continue;
      }
      // 미처리 칸만 보여 줬는데도 모델이 판단하지 못하고 사용자 확인으로 끝내려 하면, 그 가운데 비어 있는 선택 칸은 채우지 않고
      // '자료 없음'으로 넘긴다(다람쥐가 비워 둔 칸으로 알린다). 필수 칸은 그대로 두어 사용자에게 묻는다. 화면마다 한 번만 한다
      // (2026-11-14 토스: 포트폴리오·지원 경로·증빙 서류 같은 선택 칸 때문에 나머지 진행 없이 끝남).
      if(proposal.suggestion.action==='needs_user_input'&&reviewFocus.length&&!(journal.reviewFocusSkips??[]).includes(session.page.url())){
        const skippedRefs=[];
        for(const element of reviewFocus){const field=coverage.field(snapshot,element.ref);
          // 파일 칸은 넘기지 않는다. 승인 파일이 있는데 고르지 못한 경우가 있어 아래의 파일 재검토가 맡는다.
          if(!field||field.required||field.status!=='unprocessed'||element.valuePresent!==false||element.type==='file')continue;
          coverage.resolution(snapshot,element.ref,Object.assign(new Error('WEB_ACTION_MATERIAL_MISSING'),{code:'WEB_ACTION_MATERIAL_MISSING'}));
          journal.optionalNoMaterial??=[];
          if(!journal.optionalNoMaterial.some(row=>row.fieldKey===field.fieldKey))journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,
            writeDispatched:false,reason:'WEB_ACTION_MATERIAL_MISSING',cause:'MODEL_NO_DECISION'});
          skippedRefs.push(element.ref);}
        if(skippedRefs.length){
          journal.reviewFocusSkips??=[];journal.reviewFocusSkips.push(session.page.url());delete journal.pendingReviewFocus;
          history.push(JSON.stringify({event:'material_resolution',result:'no_approved_material_for_optional_field',refs:skippedRefs,write_dispatched:false,
            instruction:'These empty optional fields were left unchanged because no approved material was chosen for them. Do not review them again. Continue with any other remaining field; if a draft-save control exists use it, otherwise finish.'}));
          await persist('optional_fields_left_empty');await snapshot.close();snapshot=null;continue;
        }
      }
      // 모델이 끝내려 하는데 손대지 않은 빈 필수 칸이 남아 있으면 '자료 없음'으로 표시해 말풍선으로 묻는다. 칸마다 한 번만 한다
      // (2026-11-14 토스 '채용 공고를 접한 경로': 필수인데 미처리로 남은 채 작업이 끝남). 파일 칸은 아래의 파일 재검토가 맡는다.
      if(!recoveryOnly&&!!userInput?.take&&['done','needs_user_input'].includes(proposal.suggestion.action)){
        // 묻기 전에 한 번은 그 필수 칸부터 채우게 한다. 이력 묶음의 별표 칸처럼 저장한 값이 있는데 모델이 아직 손대지 않은 칸이 있다
        // (2026-11-16 그리팅 다우데이타: 95번째 판단에서 끝내려 해 저장 값이 있는 '상훈명'·'교육기관'을 물음). 진행이 없는데 다시 끝내려 하면 그때 묻는다.
        {const untouched=coverage.currentFields(snapshot).filter(field=>{const element=decisionObservation.elements.find(row=>row.ref===field.elementRef);
            return field.required&&field.status==='unprocessed'&&field.kind!=='file'&&element&&element.type!=='file'&&element.valuePresent===false&&
              !coverage.identityAmbiguous(snapshot,field.elementRef)&&!(journal.optionalNoMaterial??[]).some(row=>row.fieldKey===field.fieldKey);});
          const version=genericProgressVersion(coverage);journal.requiredFinishNudges??=[];
          if(untouched.length&&journal.requiredFinishNudges.length<12&&!journal.requiredFinishNudges.some(row=>row.progressVersion===version)){
            journal.requiredFinishNudges.push({sequence,progressVersion:version,remaining:untouched.length,writeDispatched:false});
            history.push(JSON.stringify({event:'validation_feedback',result:'required_fields_not_reviewed',refs:untouched.slice(0,12).map(field=>field.elementRef),write_dispatched:false,
              instruction:'Do not finish yet. These empty required fields have not been reviewed. Fill each one that has approved material, one at a time. The person will be asked for the others afterwards.'}));
            await persist('required_finish_reconsideration');await snapshot.close();snapshot=null;continue;
          }}
        const askRefs=[];
        for(const field of coverage.currentFields(snapshot)){
          // 이번 판단에서 모델에게 실제로 보여 준 칸만 '모델이 남긴 칸'으로 본다. 파일 칸만 보여 주는 단계에서 넘어가려 했을 때, 보여 주지도 않은
          // 필수 칸(저장 값이 있는 상훈명·교육기관)을 자료 없음으로 물었다(2026-11-16 그리팅 다우데이타).
          const element=decisionObservation.elements.find(row=>row.ref===field.elementRef);
          if(!field.required||field.status!=='unprocessed'||field.kind==='file'||!element||element.type==='file'||element.valuePresent!==false||
            coverage.identityAmbiguous(snapshot,field.elementRef)||(journal.optionalNoMaterial??[]).some(row=>row.fieldKey===field.fieldKey))continue;
          coverage.resolution(snapshot,field.elementRef,Object.assign(new Error('WEB_ACTION_MATERIAL_MISSING'),{code:'WEB_ACTION_MATERIAL_MISSING'}));
          journal.optionalNoMaterial??=[];
          journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,writeDispatched:false,
            reason:'WEB_ACTION_MATERIAL_MISSING',cause:'REQUIRED_LEFT_UNPROCESSED'});
          askRefs.push(field.elementRef);}
        if(askRefs.length){
          history.push(JSON.stringify({event:'material_resolution',result:'required_field_needs_person',refs:askRefs,write_dispatched:false,
            instruction:'These empty required fields have no approved material. The person will be asked for them. Do not fill or review them. Continue with any other remaining field; otherwise finish.'}));
          await persist('required_fields_need_person');await snapshot.close();snapshot=null;continue;
        }
      }
      if(!recoveryOnly&&['done','needs_user_input'].includes(proposal.suggestion.action)&&program.allowedActions.includes('upload')){
        const completion=await inspectGenericCompletion({snapshot,expectations:currentMrsCompletionExpectations(journal,receipts),approvedMaterials,coverage});
        const reconsider=genericFileReconsideration({action:proposal.suggestion.action,completion,observation,
          currentFields:coverage.currentFields(snapshot).filter(f=>!coverage.identityAmbiguous(snapshot,f.elementRef)),
          attempts:journal.fileReconsiderations??[],remainingSteps:program.maxSteps-step-1});
        if(reconsider){
          journal.fileReconsiderations??=[];journal.fileReconsiderations.push({...reconsider,sequence,writeDispatched:false});
          journal.pendingFileFocus=reconsider;history.push(reconsider.feedback);await persist('file_reconsideration_pending');
          await snapshot.close();snapshot=null;continue;
        }
      }
      if(!recoveryOnly&&program.allowedActions.includes('check')){
        // 사이트 규약이 '새 행의 사이트 기본 선택'이라고 표시한 선택은 저장·다음으로 넘어가기 전에도 승인 원본과 대조하게 한다.
        const savingClick=!!protocol&&proposal.suggestion.action==='click'&&!!chosen&&
          (GENERIC_DRAFT.test(chosen.name)||/^(?:다음|다음 단계|next|continue)$/i.test(chosen.name?.trim()??''));
        const choiceReview=genericExistingChoiceReview({action:savingClick?'done':proposal.suggestion.action,observation,
          currentFields:coverage.currentFields(snapshot).filter(f=>!coverage.identityAmbiguous(snapshot,f.elementRef)&&
            (!savingClick||snapshot.targets.get(f.elementRef)?.protocolBinding?.siteDefault===true)),
          attempts:journal.existingChoiceReviews??[],remainingSteps:program.maxSteps-step-1});
        if(choiceReview){
          journal.existingChoiceReviews??=[];journal.existingChoiceReviews.push({...choiceReview,sequence,writeDispatched:false});
          journal.pendingChoiceFocus=choiceReview;history.push(choiceReview.feedback);await persist('existing_choice_review_pending');
          await snapshot.close();snapshot=null;continue;
        }
      }
      const requiredAction=protocol?.requiredAction?.(snapshot.targets.get(proposal.suggestion.element_ref));
      if(proposal.suggestion.action==='click'&&requiredAction){
        const fieldKey=coverage.field(snapshot,proposal.suggestion.element_ref)?.fieldKey;
        journal.actionReconsiderations??=[];
        genericRequire(fieldKey&&!journal.actionReconsiderations.some(row=>row.fieldKey===fieldKey&&row.progressVersion===progressVersion),
          'PC_GENERIC_SELECTION_ACTION_REQUIRED');
        journal.actionReconsiderations.push({fieldKey,progressVersion,sequence,requiredAction,writeDispatched:false});
        history.push(JSON.stringify({event:'validation_feedback',result:'material_selection_action_required',ref:chosen.ref,
          action:requiredAction,write_dispatched:false,instruction:'Use the indicated action for this observed field so the approved material is resolved and compared before selection. Do not click a raw option or invent a value.'}));
        await persist('action_reconsideration_pending');await snapshot.close();snapshot=null;continue;
      }
      // 검색해서 고르는 입력 칸(role=combobox)에 글자만 넣으면 넣은 직후에는 값이 보여 확인됨으로 기록되지만, 사이트는 목록에서 고르지 않은
      // 글자를 지운다(2026-11-14 그리팅 다우데이타 대학교 학교명·회사명·자격증명이 빈 채 남음). 넣지 않고 고르기(select) 동작을 쓰라고 알린다.
      // 사이트 규약(MRS)이 검색 입력을 정한 칸과 이메일 칸은 그대로 둔다. 같은 칸에서 두 번 알려도 바뀌지 않으면 기존처럼 넣는다.
      if(proposal.suggestion.action==='fill'&&chosen?.role==='combobox'&&chosen.tag==='input'&&chosen.type!=='email'&&!/e-?mail|이메일/i.test(chosen.name??'')&&
        !snapshot.targets.get(chosen.ref)?.protocolBinding){
        const field=coverage.field(snapshot,chosen.ref);journal.comboboxFillRejections??=[];
        if(field&&journal.comboboxFillRejections.filter(row=>row.fieldKey===field.fieldKey).length<2){
          journal.comboboxFillRejections.push({fieldKey:field.fieldKey,sequence,writeDispatched:false});
          history.push(JSON.stringify({event:'validation_feedback',result:'search_selection_action_required',ref:chosen.ref,action:'select',write_dispatched:false,
            instruction:'This is a search-and-pick field. Typed text alone is discarded by the site. Use the select action on this same field so the matching option is picked from its list.'}));
          await persist('combobox_fill_rejected');await snapshot.close();snapshot=null;continue;
        }
      }
      // 선택 칸(combobox)을 '누르기'로 열지 않는다. 열면 목록 창의 이름 없는 칸·선택지가 관찰에 섞이고, 승인 자료 대조 없이 선택지를
      // 누르게 된다. 자료가 없다고 확인된 칸은 그대로 두라고 알리고, 그 밖에는 고르기(select) 동작을 쓰라고 알린다
      // (2026-11-14 토스 '채용 공고를 접한 경로': 자료 없는 선택 칸을 눌러 연 뒤 중단).
      if(proposal.suggestion.action==='click'&&!requiredAction&&chosen?.role==='combobox'&&!snapshot.targets.get(chosen.ref)?.protocolBinding){
        const field=coverage.field(snapshot,chosen.ref);
        if(field){
          journal.comboboxClickRejections??=[];
          // 이미 승인 값으로 고른 선택 칸을 다시 누르려는 것이면, 거절하고 다음부터 그 칸을 보여 주지 않는다(2026-11-14 그리팅 성별: 세 번 눌러 멈춤).
          if(field.status==='confirmed'){journal.textClickRejections??=[];journal.textClickRejections.push({fieldKey:field.fieldKey,sequence,writeDispatched:false});}
          // 세 번째에도 누르기만 하면 작업을 끝내지 않고 그 칸을 확인 필요로 남겨 사용자에게 묻는다. 다음부터는 후보에서 뺀다
          // (2026-11-16 그리팅 동아쏘시오: 선택 칸을 네 번 눌러 61번째 판단에서 작업이 끝남).
          else if(journal.comboboxClickRejections.filter(row=>row.fieldKey===field.fieldKey).length>=2&&!['unavailable','ambiguous','user_filled'].includes(field.status)){
            coverage.resolution(snapshot,chosen.ref,Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'}));
            journal.optionalNoMaterial??=[];
            if(!journal.optionalNoMaterial.some(row=>row.fieldKey===field.fieldKey))journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,
              writeDispatched:false,reason:'WEB_ACTION_MATERIAL_UNCERTAIN',cause:'SELECTION_ACTION_NOT_USED'});
          }
          genericRequire(journal.comboboxClickRejections.length<40,'PC_GENERIC_SELECTION_ACTION_REQUIRED');
          journal.comboboxClickRejections.push({fieldKey:field.fieldKey,sequence,writeDispatched:false});
          const noMaterial=['unavailable','ambiguous'].includes(field.status);
          history.push(JSON.stringify({event:'validation_feedback',result:noMaterial?'selection_field_left_unchanged':'material_selection_action_required',ref:chosen.ref,
            ...(noMaterial?{}:{action:'select'}),write_dispatched:false,
            instruction:noMaterial?'No approved material was chosen for this selection field. Leave it unchanged and do not open it. Continue with the other fields.'
              :'Do not click this selection field open. Use the select action on it so the approved material is resolved and compared before choosing.'}));
          await persist('combobox_click_rejected');await snapshot.close();snapshot=null;continue;
        }
      }
      // 승인 값을 넣기 시작한 화면에서, 칸이 아니고 진행(저장·다음·추가·첨부·검색 등)과도 무관한 일반 단추는 누르지 않는다.
      // 넣을 것이 떨어진 모델이 국가번호 단추 같은 것을 눌러 막힌 요청 하나로 작업이 끝났다(2026-11-14 그리팅 '🇰🇷 +82').
      // 누르지 않고 알려 준 뒤 다음부터 보여 주지 않는다. 규약이 묶은 제어와 선택지·탭·라디오·체크는 해당하지 않는다.
      if(proposal.suggestion.action==='click'&&!requiredAction&&chosen&&formStarted&&(chosen.tag==='button'&&(!chosen.role||chosen.role==='button'))&&
        !snapshot.targets.get(chosen.ref)?.protocolBinding&&!coverage.field(snapshot,chosen.ref)&&!GENERIC_DRAFT.test(chosen.name??'')&&
        // 주소 찾기 단추는 '찾기'가 들어 있어도 누르지 않는다. 외부 우편번호 서비스 창을 열어 이 작업이 다룰 수 없는 요청이 나가고, 막힌 요청 하나로
        // 작업이 끝난다(2026-11-15 그리팅 다우데이타 '주소 찾기'). 주소는 사용자가 직접 찾는다.
        (!GENERIC_PROGRESS_BUTTON.test(String(chosen.name??''))||GENERIC_ADDRESS_SEARCH.test(String(chosen.name??'')))){
        journal.plainButtonRejections??=[];
        genericRequire(journal.plainButtonRejections.length<12,'PC_GENERIC_CLICK_NO_PROGRESS');
        journal.plainButtonRejections.push({name:String(chosen.name??'').slice(0,60),pageUrl:session.page.url(),sequence,writeDispatched:false});
        history.push(JSON.stringify({event:'validation_feedback',result:'control_not_usable',ref:chosen.ref,write_dispatched:false,
          instruction:'This button is not a form field and does not save or advance the form. It was not clicked. Continue with remaining fields; if nothing remains that has approved material, respond with done or needs_user_input.'}));
        await persist('plain_button_rejected');await snapshot.close();snapshot=null;continue;
      }
      // 글 입력 칸을 '누르기'만 하는 것은 아무 일도 하지 않는다. 누르지 않고 알려 준 뒤, 이미 채운 칸이면 다음부터 보여 주지 않는다
      // (2026-11-14 그리팅 '지원 경로': 값을 넣은 글 칸을 되풀이해 눌러 진행 없음으로 멈춤).
      if(proposal.suggestion.action==='click'&&!requiredAction&&chosen&&chosen.role!=='combobox'&&!snapshot.targets.get(chosen.ref)?.protocolBinding&&
        (chosen.tag==='textarea'||chosen.tag==='input'&&!['checkbox','radio','file','button','submit','image','reset'].includes(chosen.type??'text'))){
        const field=coverage.field(snapshot,chosen.ref);
        if(field){
          journal.textClickRejections??=[];
          genericRequire(journal.textClickRejections.length<40,'PC_GENERIC_CLICK_NO_PROGRESS');
          journal.textClickRejections.push({fieldKey:field.fieldKey,sequence,writeDispatched:false});
          history.push(JSON.stringify({event:'validation_feedback',result:'text_field_click_not_needed',ref:chosen.ref,write_dispatched:false,
            instruction:'Clicking a text field does nothing. It was not clicked. If it needs a value use the fill action; if it is already filled, continue with other fields or finish.'}));
          await persist('text_click_rejected');await snapshot.close();snapshot=null;continue;
        }
      }
      const completed=await genericCompletedAction({snapshot,action:proposal.suggestion,coverage,receipts,
        expectations:journal.readbackExpectations,knownMaterials,approvedMaterials,acknowledged:journal.acknowledgedOperations});
      if(completed){
        const field=coverage.field(snapshot,proposal.suggestion.element_ref);journal.completedActionChecks??=[];
        const queryPending=field.status==='existing_unverified';
        genericRequire(journal.completedActionChecks.filter(row=>row.progressVersion===progressVersion&&row.fieldKey===field.fieldKey).length<2,
          queryPending?'PC_GENERIC_QUERY_SELECTION_LOOP':'PC_GENERIC_COMPLETED_ACTION_LOOP');
        journal.completedActionChecks.push({sequence,progressVersion,fieldKey:field.fieldKey,operationId:completed.operationId,writeDispatched:false,
          ...(queryPending?{querySelectionPending:true}:{})});
        history.push(JSON.stringify({event:queryPending?'verified_query_selection_pending':'verified_action_already_complete',
          ref:proposal.suggestion.element_ref,result:queryPending?'select_required':'already_verified',write_dispatched:false}));
        await persist('completed_action_rechecked');await snapshot.close();snapshot=null;continue;
      }
      // 승인 이력 수만큼 행이 이미 있는 묶음에는 행을 더 만들지 않는다. 누르지 않고 기존 행을 채우도록 알린다. 같은 단추는 두 번 거절한 뒤 후보에서 빼며, 페이지마다 서른 번을 넘으면 멈춘다.
      if(proposal.suggestion.action==='click'&&protocol?.cappedRecordAdds?.(snapshot,approvedMaterials).includes(proposal.suggestion.element_ref)){
        const pageUrl=session.page.url();journal.recordAddRejections??=[];
        genericRequire(journal.recordAddRejections.filter(row=>row.pageUrl===pageUrl).length<30,'PC_GENERIC_ADD_CONTROL_REPEATED');
        journal.recordAddRejections.push({sequence,pageUrl,ref:proposal.suggestion.element_ref,controlKey:genericAddControlKey(chosen),writeDispatched:false});
        history.push(JSON.stringify({event:'validation_feedback',result:'approved_records_already_have_rows',write_dispatched:false,
          issues:[{ref:proposal.suggestion.element_ref,issue:'no_remaining_approved_record'}],
          instruction:'Every approved record of this section already has a row. Do not add another row. Fill the existing rows or continue with other sections.'}));
        await persist('record_add_rejected');await snapshot.close();snapshot=null;continue;
      }
      // 이전 버튼·단계 탭은 누르지 않고 관찰된 다음 버튼을 쓰도록 알린다. 페이지마다 세 번을 넘으면 멈춘다.
      if(proposal.suggestion.action==='click'&&await protocol?.stepTab?.(snapshot.targets.get(proposal.suggestion.element_ref))){
        const pageUrl=session.page.url();journal.stepTabRejections??=[];
        genericRequire(journal.stepTabRejections.filter(row=>row.pageUrl===pageUrl).length<3,'PC_GENERIC_STEP_TAB_REPEATED');
        journal.stepTabRejections.push({sequence,pageUrl,ref:proposal.suggestion.element_ref,writeDispatched:false});
        history.push(JSON.stringify({event:'validation_feedback',result:'step_tab_not_supported',write_dispatched:false,
          issues:[{ref:proposal.suggestion.element_ref,issue:'step_tab_click_not_supported'}],
          instruction:'Do not go back or use the step tabs. Stored steps need no revisit. Use the observed next button to move to the next step, or finish if everything is already stored.'}));
        journal.pendingNextFocus=true;
        await persist('step_tab_rejected');await snapshot.close();snapshot=null;continue;
      }
      // 사이트 규약이 없는 일반 양식: 방금 채운 이력 구분(경력 등)의 승인 이력을 이미 모두 쓴 뒤에는 '추가'를 누르지 않는다.
      // 누르면 넣을 이력이 없는 빈 행이 생기고, 행이 둘이 되면서 먼저 채운 행의 칸 식별까지 바뀐다(2026-11-14 토스: 경력 한 건을 채운 직후 '추가').
      if(proposal.suggestion.action==='click'&&!protocol?.cappedRecordAdds&&/추가|^\+$|\badd\b/i.test(chosen?.name??'')&&!/파일|첨부|file|attach/i.test(chosen?.name??'')){
        const usedRefs=receipts.filter(row=>typeof row.materialRef==='string'&&row.materialRef.startsWith('profile:')&&row.status!=='needs_review')
          .map(row=>row.materialRef.split(':').slice(0,2).join(':'));
        const sectionOf=record=>approvedMaterials.find(item=>item.kind==='profile'&&item.sourceRecordRef===record&&typeof item.label==='string')?.label.split(' · ')[0]??null;
        const lastSection=usedRefs.length?sectionOf(usedRefs.at(-1)):null;
        const sectionRecords=lastSection?new Set(approvedMaterials.filter(item=>item.kind==='profile'&&item.sourceRecordRef&&
          typeof item.label==='string'&&item.label.startsWith(lastSection+' · ')).map(item=>item.sourceRecordRef)):new Set();
        const usedInSection=new Set(usedRefs.filter(record=>sectionRecords.has(record)));
        // 단추 이름이나 문맥이 다른 구분을 가리키면(예: '학력 추가') 막지 않는다.
        const namesOther=lastSection&&[...new Set(approvedMaterials.filter(item=>item.kind==='profile'&&item.sourceRecordRef&&typeof item.label==='string')
          .map(item=>item.label.split(' · ')[0]))].some(section=>section!==lastSection&&((chosen.name??'')+' '+(chosen.context??'')).includes(section));
        // 학력 한 건 안의 '전공 추가'는 누르지 않는다. 저장한 학력에는 전공이 하나씩이라 더 넣을 전공이 없고, 누르면 빈 필수 행만 생긴다
        // (2026-11-15 그리팅 넛지헬스케어: 전공을 채운 뒤 '전공 추가'를 눌러 요청 차단으로 작업이 끝남).
        const singleSubItem=/^(?:전공|복수전공|부전공)\s*추가$/.test(String(chosen?.name??'').trim());
        // 추가 단추가 속한 묶음의 이름으로 구분을 가린다. 저장 구분이 없는 묶음(프로젝트·봉사·해외경험·외국어활용능력)이나 승인 이력이 없는 구분에는
        // 행을 만들지 않고, 승인 이력이 있는 구분도 이력 수보다 많은 행은 만들지 않는다(첫 행은 이미 있으므로 '추가'는 이력 수 - 1번까지).
        // 방금 채운 구분만 보던 기준으로는 넣을 이력이 없는 묶음의 '항목 추가'를 막지 못해, 빈 행이 스무 개 넘게 생기고 판단 한도에서 끝났다
        // (2026-11-15 그리팅 AXA: 칸 65개 → 183개, PC_INPUT_ACTION_LIMIT).
        const addSection=genericContextSection(String(chosen?.context??'')+' '+String(chosen?.name??''));
        const addRecords=addSection&&addSection!=='UNSAVED'?new Set(approvedMaterials.filter(item=>item.kind==='profile'&&item.sourceRecordRef&&
          typeof item.label==='string'&&item.label.startsWith(addSection+' · ')).map(item=>item.sourceRecordRef)):new Set();
        const addKey=String(chosen?.context??'').replace(/\s+/g,' ').trim().slice(0,80)||'(이름 없음)';
        const addsDone=(journal.recordAddsAllowed??[]).filter(row=>row.pageUrl===session.page.url()&&row.key===addKey).length;
        const noRoom=addSection==='UNSAVED'||addSection&&addsDone>=Math.max(0,addRecords.size-1)||!addSection&&addsDone>=3;
        if(singleSubItem||noRoom||sectionRecords.size&&usedInSection.size>=sectionRecords.size&&!namesOther){
          const pageUrl=session.page.url();journal.recordAddRejections??=[];
          genericRequire(journal.recordAddRejections.filter(row=>row.pageUrl===pageUrl).length<30,'PC_GENERIC_ADD_CONTROL_REPEATED');
          journal.recordAddRejections.push({sequence,pageUrl,ref:proposal.suggestion.element_ref,controlKey:genericAddControlKey(chosen),writeDispatched:false,generic:true});
          // 같은 '추가'를 되풀이하지 않도록, 다음 한 번은 아직 처리하지 않은 칸만 보여 준다(어느 칸에 무엇을 넣을지는 정하지 않는다).
          {const refs=coverage.currentFields(snapshot).filter(field=>field.status==='unprocessed').map(field=>field.elementRef);
            if(refs.length&&journal.recordAddRejections.filter(row=>row.pageUrl===pageUrl&&row.generic).length>1)journal.pendingReviewFocus={pageUrl,refs};}
          history.push(JSON.stringify({event:'validation_feedback',result:'approved_records_already_have_rows',write_dispatched:false,
            issues:[{ref:proposal.suggestion.element_ref,issue:'no_remaining_approved_record'}],
            instruction:'Every approved record of this section already has a row. Do not add another row. Fill the remaining fields of the existing rows or continue with other sections.'}));
          await persist('record_add_rejected');await snapshot.close();snapshot=null;continue;
        }
        // 막지 않은 '추가'는 묶음별로 세어 둔다. 다음에 같은 묶음의 '추가'를 고르면 이 횟수로 남은 자리를 가린다.
        journal.recordAddsAllowed??=[];journal.recordAddsAllowed.push({sequence,pageUrl:session.page.url(),key:addKey,writeDispatched:false});
      }
      // 이 단계에 저장할 승인 입력이 없으면 임시저장을 보내지 않고 두 번까지 알려 준다. 다음 행동은 대신 정하지 않는다.
      if(proposal.suggestion.action==='click'&&GENERIC_DRAFT.test(chosen.name)&&protocol?.nothingToSave?.()){
        const pageUrl=session.page.url();journal.emptySaveNotices??=[];
        if(journal.emptySaveNotices.filter(row=>row.pageUrl===pageUrl).length<2){
          journal.emptySaveNotices.push({sequence,pageUrl,writeDispatched:false});
          history.push(JSON.stringify({event:'validation_feedback',result:'nothing_to_save',write_dispatched:false,
            issues:[{ref:proposal.suggestion.element_ref,issue:'no_approved_input_on_this_step'}],
            instruction:'No approved value was entered on this step, so there is nothing to save. Do not click save. Continue with remaining fields or the next step. If every observed value is already stored, respond with the done action.'}));
          await persist('empty_save_reconsideration_pending');await snapshot.close();snapshot=null;continue;
        }
      }
      // 승인 이력을 넣을 행을 추가하지 않고 저장·다음으로 넘어가려 하면 페이지마다 여덟 번까지 추가 제어를 알려 준다. 값이나 다음 행동을 대신 정하지 않는다.
      if(proposal.suggestion.action==='click'&&protocol?.pendingRecordAdds&&(GENERIC_DRAFT.test(chosen.name)||/^(?:다음|다음 단계|next|continue)$/i.test(chosen.name?.trim()??''))){
        const pendingAdds=protocol.pendingRecordAdds(snapshot,approvedMaterials,decisionObservation.elements),pageUrl=session.page.url();
        journal.recordAddNudges??=[];
        if(pendingAdds.length&&journal.recordAddNudges.filter(row=>row.pageUrl===pageUrl).length<8){
          const previous=journal.recordAddNudges.at(-1);
          if(previous?.pageUrl===pageUrl&&previous.sequence===sequence-1&&previous.refs.join()===pendingAdds.join())journal.pendingAddFocus=true;
          journal.recordAddNudges.push({sequence,pageUrl,refs:pendingAdds,writeDispatched:false});
          history.push(JSON.stringify({event:'validation_feedback',result:'approved_records_not_entered',write_dispatched:false,
            issues:pendingAdds.map(ref=>({ref,issue:'approved_record_rows_not_added'})),
            instruction:'Approved history records for these sections are not entered yet. Use a listed add control to add a row and enter the approved record before saving or moving to the next step.'}));
          await persist('record_add_reconsideration_pending');await snapshot.close();snapshot=null;continue;
        }
      }
      const beforeNext=genericForwardNeedsComparison(proposal.suggestion,chosen,coverage.currentFields(snapshot));
      if(beforeNext||proposal.suggestion.action==='click'&&GENERIC_DRAFT.test(chosen.name)){
        journal.unreadReasons=observation.unreadReasons;
        genericRequire(!observation.unreadReasons.length,'PC_GENERIC_UNREAD_FRAME');
        journal.completion=await inspectGenericCompletion({snapshot,expectations:currentMrsCompletionExpectations(journal,receipts),approvedMaterials,coverage});
        journal.completion.coverage=coverage.summary();
        journal.completion.blocked||=!genericCoverageSaveReady(journal.completion.coverage);sourceGroupCompletion(journal.completion,journal,approvedMaterials);
        let recoveryDraft=false;
        if(recoveryOnly){
          genericRequire(!beforeNext&&!journal.completion.coverage.overflow&&!journal.completion.coverage.ambiguousFields&&
            !journal.completion.mismatchedApproved.length&&!journal.completion.pendingUploads.length&&
            coverage.currentFields(snapshot).every(field=>!coverage.identityAmbiguous(snapshot,field.elementRef)),
            'PC_GENERIC_RECOVERY_TARGET_CHANGED');
          await checkProgram();
          journal.recoveryDraftReview={sequence,...await protocol.verifyRecoveryDraft(snapshot,proposal.suggestion)};
          recoveryDraft=true;
        }
        // MRS 단계 양식의 임시저장·다음은 현재 단계만 저장한다. 이전 단계의 보류 선택 항목으로 이 단계의 재판단·저장을 막지 않는다.
        const stepScopedSave=protocol?.adapter==='mrs-step.v1';
        if(journal.completion.blocked&&!recoveryDraft){
          // 모델 후보에서 숨긴 미선택 동료의 ref를 재판단 지시에 보내지 않는다. 전체 저장 검사는 그대로 유지한다.
          // 다음 버튼만 보여 준 판단에서도 미검토 칸 안내는 전체 관찰 기준으로 만든다.
          const feedbackObservation=nextFocus.length===1?baseDecisionObservation:decisionObservation;
          const feedback=genericSaveRecoveryFeedback({completion:journal.completion,observation:feedbackObservation,
            attempts:journal.saveRecoveries?.filter(row=>row.progressVersion===progressVersion).length??0,
            remainingSteps:program.maxSteps-step-1,currentFields:coverage.currentFields(snapshot)
              .filter(field=>feedbackObservation.elements.some(element=>element.ref===field.elementRef)),currentFieldsOnly:beforeNext||stepScopedSave,
            deferredOptional:(journal.optionalNoMaterial??[]).filter(row=>{
              const current=coverage.currentFields(snapshot).find(field=>field.fieldKey===row.fieldKey);
              return current&&!coverage.identityAmbiguous(snapshot,current.elementRef);
            })});
          if(feedback){
            journal.saveRecoveries??=[];
            journal.saveRecoveries.push({sequence,pageRevision:observation.pageRevision,progressVersion,feedback,writeDispatched:false,
              ...(beforeNext?{boundary:'before_next_step'}:{})});
            journal.pendingSaveRecoveryRevision=observation.pageRevision;history.push(feedback);
            try{const refs=JSON.parse(feedback).issues.filter(row=>row.issue==='observed_field_not_reviewed').map(row=>row.ref);
              if(beforeNext&&refs.length)journal.pendingReviewFocus={pageUrl:session.page.url(),refs};}catch{}
            await persist(beforeNext?'navigation_reconsideration_pending':'save_reconsideration_pending');
            await snapshot.close();snapshot=null;
            continue;
          }
        }
        const optionalDraft=!recoveryDraft&&!beforeNext&&GENERIC_DRAFT.test(chosen.name)&&genericOptionalDraftReady({
          completion:journal.completion,observation,currentFields:coverage.currentFields(snapshot),stepScoped:stepScopedSave,
          deferredOptional:(journal.optionalNoMaterial??[]).filter(row=>{
            const current=coverage.currentFields(snapshot).find(field=>field.fieldKey===row.fieldKey);
            return current&&!coverage.identityAmbiguous(snapshot,current.elementRef);
          })});
        if(optionalDraft)journal.optionalDraftReview={sequence,fieldKeys:journal.completion.coverage.items
          .filter(row=>row.status==='ambiguous').map(row=>row.fieldKey),wholeFormComplete:false};
        await persist(journal.completion.blocked&&!optionalDraft&&!recoveryDraft?'needs_review':'save_prepared');
        genericRequire(!journal.completion.blocked||optionalDraft||recoveryDraft,'PC_GENERIC_INCOMPLETE_FORM');
      }
      const clickTargetSha256=proposal.suggestion.action==='click'?genericDigest(chosen):null;
      // 두 번 눌러도 달라지지 않은 것을 또 고르면 누르지 않는다. 작업 전체를 끝내지 않고 그 요소를 모델에게 다시 보여 주지 않은 채 이어간다
      // (2026-11-15 그리팅 다우데이타: 읽기 전용 우편번호·주소 칸을 번갈아 누르다 119번째 판단에서 20칸을 남기고 종료). 이런 거절이 쌓이면 그때 멈춘다.
      if(clickTargetSha256&&journal.clickProgress.dispatches.filter(row=>row.targetSha256===clickTargetSha256).length>=2){
        journal.noProgressClickRejections??=[];
        genericRequire(journal.noProgressClickRejections.length<12,'PC_GENERIC_CLICK_NO_PROGRESS');
        journal.noProgressClickRejections.push({targetSha256:clickTargetSha256,sequence,writeDispatched:false});
        history.push(JSON.stringify({event:'validation_feedback',result:'click_has_no_effect',ref:proposal.suggestion.element_ref,write_dispatched:false,
          instruction:'Clicking this control twice changed nothing, so it was not clicked again. Do not choose it. Continue with the other fields; if nothing else remains, finish.'}));
        await persist('click_no_progress_rejected');await snapshot.close();snapshot=null;continue;
      }
      let materialTarget;
      try{materialTarget=await genericActionMaterialTarget(snapshot,proposal.suggestion);}
      catch(error){
        // 어느 칸의 목록인지 알 수 없는 선택지를 누르려던 경우는 여기서 먼저 걸린다. 아무것도 쓰지 않았으므로 아래 실행 단계의 같은 경우와 똑같이
        // 열린 목록을 닫고 그 칸에 고르기(select)를 쓰라고 알린 뒤 이어간다(2026-11-17 그리팅 다우데이타: 회사명 목록의 '직접 입력하기'를 눌러 140번째 판단에서 종료).
        journal.optionControlRejections??=[];
        if((error?.code??error?.message)!=='PC_GENERIC_OPTION_CONTROL_UNCONFIRMED'||snapshot.used||journal.optionControlRejections.length>=8)throw error;
        journal.optionControlRejections.push({sequence,writeDispatched:false});
        await session.page.keyboard.press('Escape').catch(()=>{});
        history.push(JSON.stringify({event:'validation_feedback',result:'option_without_field',ref:proposal.suggestion.element_ref,write_dispatched:false,
          instruction:'This option is not tied to an observed field, so it was not clicked and the open list was closed. Use the select action on the field itself. If nothing with approved material remains, respond with done.'}));
        await persist('option_control_rejected');await snapshot.close();snapshot=null;continue;
      }
      const sourceScopeKey=materialTarget?coverage.scope(snapshot,materialTarget.element.ref):null;
      const sourceBinding=sourceScopeKey?journal.sourceBindings?.[sourceScopeKey]:undefined;
      let sourceAllocation;
      // 사이트 규약이 아는 칸·공식 필드 연결만 알려 준다. 자료 선택과 이력 배정은 중앙이 한다.
      const sourceFieldHint=materialTarget?protocol?.fieldHint?.(snapshot.targets.get(materialTarget.element.ref))??null:null;
      const bound=()=>({programId:program.id,sequence,siteSessionId:journal.siteSessionId,observationHash:proposal.observationHash,
        pageRevision:observation.pageRevision,action:proposal.suggestion,...(sourceScopeKey?{sourceScopeKey,...(sourceBinding?{sourceBinding}:{})}:{}),
        ...(sourceAllocation?{sourceAllocationId:sourceAllocation.allocationId}:{})});
      let receipt,materialResolved=false,authorizationAttempted=false;
      genericRequire(!coverage.identityAmbiguous(snapshot,materialTarget?.element.ref??proposal.suggestion.element_ref),'PC_GENERIC_FIELD_SCOPE_UNCONFIRMED');
      if(program.sourceAllocationContract==='source-record-allocation.v1'&&!sourceBinding&&materialTarget&&
        ['fill','select','check'].includes(proposal.suggestion.action)&&
        new Set(approvedMaterials.filter(item=>item.kind==='profile'&&item.sourceRecordRef).map(item=>item.sourceRecordRef)).size>1){
        let group;
        try{group=await captureGenericSourceGroup(snapshot,coverage,materialTarget,{elements:request.elements,
          bindings:journal.sourceBindings,acknowledged:journal.acknowledgedOperations,
          effects:journal.effectRechecks,accepted:journal.acceptedEffectRechecks});
        }catch(error){
          // 묶음의 다른 칸이 보존 대상(이미 값이 있는 칸)이라 관찰에서 빠지면 남은 칸 하나로는 묶음을 관찰할 수 없다. 아무것도 쓰지 않았으므로
          // 작업을 끝내지 않고 이력 배정 없이 칸 이름과 묶음 이름으로 자료를 찾는다(2026-11-15 그리팅 긴트: 6번째 판단에서 9칸을 남기고 종료).
          // 같은 묶음의 다른 칸을 이미 보류한 경우도 같다. 전에는 그 칸을 확인 필요로 남겨 사용자에게 물었다(다우데이타 어학 '만점기준').
          if((error?.code??error?.message)!=='PC_GENERIC_SOURCE_OBSERVATION_INCOMPLETE'||snapshot.used)throw error;
          journal.sourceGroupSkips??=[];journal.sourceGroupSkips.push({sequence,sourceScopeKey,reason:'PC_GENERIC_SOURCE_OBSERVATION_INCOMPLETE',writeDispatched:false});
          group=null;
        }
        // 칸이 한두 개뿐인 묶음(대상/비대상 라디오 한 쌍, 어학 묶음 안의 취득점수)은 그 칸만으로 어느 이력인지 가릴 수 없다. 이력 배정을 하지 않고
        // 칸 이름과 묶음 이름으로 자료를 찾는다. 배정을 맡기면 엉뚱한 이력이 배정돼 저장 값이 있는 칸을 물었다(2026-11-16 그리팅 스타자동차 '장애여부').
        // 사이트 규약에 묶인 칸은 규약의 배정을 그대로 쓴다.
        if(group&&group.fieldRefs.length<=2&&!snapshot.targets.get(materialTarget.element.ref)?.protocolBinding){
          journal.sourceGroupSkips??=[];journal.sourceGroupSkips.push({sequence,sourceScopeKey,reason:'SMALL_GROUP',writeDispatched:false});group=null;}
        if(group){
          const fieldHints=[...group.fieldRefs,...(group.otherOccupiedGroups??[]).flatMap(other=>other.fieldRefs)].flatMap(ref=>{
            const hint=protocol?.fieldHint?.(snapshot.targets.get(ref));return hint?[{ref,...hint}]:[];});
          if(fieldHints.length)group.fieldHints=fieldHints;
          genericRequire(typeof transport.allocateSource==='function','PC_GENERIC_SOURCE_ALLOCATION_UNAVAILABLE');
          journal.sourceGroupAttempts??=[];journal.sourceGroupAttempts.push({sequence,sourceScopeKey,observation:group,state:'pending',writeDispatched:false});
          const attempt=journal.sourceGroupAttempts.at(-1);await persist('source_group_pending');
          try{
            genericRequire(group.instructionCoverage.complete,'PC_GENERIC_SOURCE_INSTRUCTIONS_UNCONFIRMED');
            const allocation=await transport.allocateSource(device,job,{...bound(),sourceGroupObservation:group},localSignal);
            sourceAllocation=validateGenericSourceAllocation(allocation,{program,request,group,approvedMaterials,
              bindings:journal.sourceBindings,allocations:journal.sourceAllocations});
            attempt.state=sourceAllocation?'allocated':'not_applicable';attempt.result=allocation;
            if(sourceAllocation){journal.sourceAllocations??={};journal.sourceAllocations[sourceScopeKey]=sourceAllocation;}
            await persist('source_group_checked');
          }catch(error){
            // 칸이 한두 개뿐인 작은 묶음(어학 묶음 안의 '취득점수')은 그 칸만으로 어느 이력인지 가릴 수 없다. 이력 배정 없이 칸 이름과 묶음 이름으로
            // 자료를 찾게 한다(2026-11-15 그리팅 다우데이타: 저장한 어학 점수가 있는데도 이력 미확정으로 물음).
            if(error?.code==='WEB_ACTION_SOURCE_RECORD_UNCERTAIN'&&group.fieldRefs.length<=2&&!snapshot.used){
              attempt.state='not_applicable';attempt.fallback='SMALL_GROUP';await persist('source_group_checked');
            }else{attempt.state='needs_review';attempt.errorCode=genericActionFailureCode(error);
            coverage.resolution(snapshot,materialTarget.element.ref,error);await persist('source_group_needs_review');
            // 저장된 칸은 보존 대상으로 관찰에서 빠져 중앙이 카드의 이력을 확정하지 못할 수 있다.
            // 비어 있는 선택 항목이면 입력하지 않고 미확정으로 남긴 채 다른 항목을 이어간다. 필수 항목은 계속 멈춘다.
            const optional=coverage.field(snapshot,materialTarget.element.ref);
            // 값이 하나도 없는 새 행(모델이 '추가'로 만든 빈 행)에 넣을 승인 이력을 정하지 못하면, 필수 칸이어도 작업을 끝내지 않는다.
            // 그 행은 채우지 않고 확인 필요로 남긴 채 다른 항목을 이어간다(2026-11-14 토스: 경력 한 건을 채운 뒤 빈 경력 행에서 중단).
            const emptyRow=group.fieldRefs.every(ref=>request.elements.find(element=>element.ref===ref)?.valuePresent!==true);
            if(error?.code==='WEB_ACTION_SOURCE_RECORD_UNCERTAIN'&&!snapshot.used&&optional&&(!optional.required||emptyRow)&&
              materialTarget.element.valuePresent===false&&!(journal.optionalNoMaterial??[]).some(row=>row.fieldKey===optional.fieldKey)){
              journal.optionalNoMaterial??=[];
              journal.optionalNoMaterial.push({fieldKey:optional.fieldKey,elementRef:optional.elementRef,sequence,writeDispatched:false,
                reason:'WEB_ACTION_MATERIAL_UNCERTAIN',cause:'WEB_ACTION_SOURCE_RECORD_UNCERTAIN',sourceScopeKey});
              history.push(JSON.stringify({event:'material_resolution',result:'optional_field_matching_deferred',ref:optional.elementRef,write_dispatched:false,
                instruction:optional.required?'No approved record could be assigned to this new empty row. Do not fill any field of this row and do not add more rows. Continue with fields of other rows and sections.'
                  :'Leave this empty optional field unchanged. Continue with other fields. This field still requires review; it is not confirmed or absent.'}));
              await persist('optional_source_record_unavailable');await snapshot.close();snapshot=null;continue;
            }
            // 양식 안내를 다 읽지 못해 이력 배정을 하지 못한 경우도 아무것도 쓰지 않았으므로 작업 전체를 끝내지 않는다. 그 칸을 확인 필요로 남기고
            // 다른 칸을 이어간다. 같은 칸에서 세 번째면 그때 멈춘다(2026-11-15 그리팅 다우데이타: 76번째 판단에서 53칸을 남기고 종료).
            if((error?.code??error?.message)==='PC_GENERIC_SOURCE_INSTRUCTIONS_UNCONFIRMED'&&!snapshot.used&&optional&&userInput?.take){
              journal.materialLeftAsIs??=[];
              if(journal.materialLeftAsIs.filter(row=>row.key===optional.fieldKey).length<2){
                coverage.resolution(snapshot,materialTarget.element.ref,Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'}));
                journal.materialLeftAsIs.push({key:optional.fieldKey,sequence,writeDispatched:false,reason:'PC_GENERIC_SOURCE_INSTRUCTIONS_UNCONFIRMED'});
                if(materialTarget.element.valuePresent===false&&!(journal.optionalNoMaterial??[]).some(row=>row.fieldKey===optional.fieldKey)){
                  journal.optionalNoMaterial??=[];journal.optionalNoMaterial.push({fieldKey:optional.fieldKey,elementRef:optional.elementRef,sequence,writeDispatched:false,
                    reason:'WEB_ACTION_MATERIAL_UNCERTAIN',cause:'PC_GENERIC_SOURCE_INSTRUCTIONS_UNCONFIRMED',sourceScopeKey});}
                history.push(JSON.stringify({event:'material_resolution',result:'left_unchanged',ref:optional.elementRef,write_dispatched:false,
                  instruction:'The record for this field could not be assigned now. Leave it exactly as it is and do not choose it again. Continue with the other fields.'}));
                await persist('source_instructions_unconfirmed');await snapshot.close();snapshot=null;continue;
              }
            }
            throw error;}}
        }
      }
      if(process.env.JOBIS_STEP_AUTOMATION==='1'&&await genericStepGate({snapshot,proposal,sequence,signal:localSignal,page:session.page})==='reobserve'){
        await snapshot.close();snapshot=null;continue;}
      try{receipt=await executeGenericAction({page:session.page,snapshot,action:proposal.suggestion,
        checkAction:plan=>{authorizationAttempted=true;return policy.checkAction(plan);},knownMaterials:[...knownMaterials.values()],sourceScopeKey,sourceBinding,sourceAllocation,
        resolveMaterial:async()=>{try{const material=await transport.resolve(device,job,{...bound(),...(sourceFieldHint?{sourceFieldHint}:{})},localSignal);
          // 여러 건이 있는 이력(학력·경력 등)의 한 값은 한 칸에만 쓴다. 사이트 규약이 없는 양식에서 같은 값이 이미 다른 칸에 확인돼 있으면
          // 다른 묶음(예: 두 번째 학력 블록)에 같은 이력을 되풀이해 넣는 것이므로 넣지 않고 확인 필요로 남긴다
          // (2026-11-14 그리팅: 대학교 전공이 학력 블록 두 곳에 들어감).
          if(material&&!material.files&&!snapshot.targets.get(proposal.suggestion.element_ref)?.protocolBinding&&
            approvedMaterials.some(item=>item.materialRef===material.materialRef&&item.sourceRecordRef)){
            const mine=coverage.field(snapshot,proposal.suggestion.element_ref)?.fieldKey;
            if(coverage.currentFields(snapshot).some(row=>row.status==='confirmed'&&row.materialRef===material.materialRef&&row.fieldKey!==mine)){
              // 선택 칸이면 따로 넣을 값이 없는 것이므로 묻지 않고 자료 없음으로 넘긴다(2026-11-15 그리팅 다우데이타: 어학 점수를 넣은 뒤
              // 옆의 '만점기준' 칸에 모델이 같은 점수를 골라 사용자에게 물음). 필수 칸은 지금처럼 확인 필요로 남긴다.
              const code=coverage.field(snapshot,proposal.suggestion.element_ref)?.required?'WEB_ACTION_MATERIAL_UNCERTAIN':'WEB_ACTION_MATERIAL_MISSING';
              throw Object.assign(new Error(code),{code});
            }
            // 이력이 여럿인 구분은 한 줄(이력 카드)에 한 이력의 값만 넣는다. 이 값의 이력이 이미 다른 줄에 쓰였거나, 이 줄에 같은 구분의 다른 이력 값이
            // 확인돼 있으면 넣지 않는다(2026-11-16 그리팅 다우데이타: 자격증 둘째 줄의 등록번호를 먼저 채우면서 첫째 자격의 번호가 들어가 두 줄의 번호가 바뀜).
            // 줄은 같은 모양의 형제가 있는 가장 가까운 묶음, 없으면 칸이 셋 이상 든 가장 가까운 묶음으로 본다. 안팎으로 겹친 묶음은 같은 줄이다.
            const info=approvedMaterials.find(item=>item.materialRef===material.materialRef),section=typeof info?.label==='string'?info.label.split(' · ')[0]:null;
            const target=snapshot.targets.get(proposal.suggestion.element_ref);
            const sectionRecords=section?new Set(approvedMaterials.filter(item=>item.kind==='profile'&&item.sourceRecordRef&&typeof item.label==='string'&&
              item.label.startsWith(section+' · ')).map(item=>item.sourceRecordRef)):new Set();
            if(target&&sectionRecords.size>1)for(const row of coverage.currentFields(snapshot)){
              if(row.status!=='confirmed'||row.fieldKey===mine||typeof row.materialRef!=='string')continue;
              const other=approvedMaterials.find(item=>item.materialRef===row.materialRef);
              if(!other?.sourceRecordRef||typeof other.label!=='string'||other.label.split(' · ')[0]!==section)continue;
              const peer=snapshot.targets.get(row.elementRef);if(!peer||peer.frame!==target.frame)continue;
              const sameRow=await target.handle.evaluate((element,otherElement)=>{
                const controls='input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([type="file"]),textarea,select,[role="combobox"]';
                const signature=box=>[...box.querySelectorAll(controls)].map(control=>(control.getAttribute('aria-label')||
                  [...(control.labels??[])].map(label=>label.textContent).join(' ')||control.getAttribute('placeholder')||'').replace(/\s+/g,'')).sort().join('|');
                const rowOf=node=>{for(let box=node.parentElement;box&&box!==node.ownerDocument.body&&box.tagName!=='FORM';box=box.parentElement){
                  const count=box.querySelectorAll(controls).length;
                  // 화면 배치용 줄(이름이 서로 다른 칸이 나란히 놓인 묶음)은 이력 줄이 아니다. 칸 이름이 똑같이 되풀이되는 형제가 있을 때만 이력 줄로 본다.
                  if(count>=2&&count<=32&&[...(box.parentElement?.children??[])].some(sibling=>sibling!==box&&sibling.querySelectorAll(controls).length===count&&
                    signature(sibling)===signature(box)))return box;
                  if(count>=3&&box.matches('fieldset,[role="group"]'))return box;}
                  return null;};
                const mineRow=rowOf(element),otherRow=rowOf(otherElement);
                if(!mineRow||!otherRow)return null;
                return mineRow===otherRow||mineRow.contains(otherRow)||otherRow.contains(mineRow);
              },peer.handle).catch(()=>null);
              if(sameRow===null)continue;
              const sameRecord=other.sourceRecordRef===info.sourceRecordRef;
              if(sameRecord!==sameRow){
                const code=coverage.field(snapshot,proposal.suggestion.element_ref)?.required?'WEB_ACTION_MATERIAL_UNCERTAIN':'WEB_ACTION_MATERIAL_MISSING';
                throw Object.assign(new Error(code),{code});
              }
            }
          }
          if(material){materialResolved=true;for(const item of material.files??[material])knownMaterials.set(item.materialRef,item);}
          else coverage.resolution(snapshot,proposal.suggestion.element_ref,{code:'PC_GENERIC_MATCH_REQUIRES_USER'});
          return material;}catch(error){coverage.resolution(snapshot,proposal.suggestion.element_ref,error);throw error;}},
        resolveFile:(material)=>transport.file(device,job,{...bound(),materialRef:material.materialRef},material.file,localSignal),
        journal:actionJournal,signal:localSignal});}
      catch(error){
        // 스크롤/동적 로딩으로 오래된 관찰이 된 경우 새 판단을 받는다. 실행권 발급 뒤에는 재시도하지 않는다.
        if(['PC_GENERIC_PAGE_CHANGED','PC_GENERIC_ELEMENT_CHANGED'].includes(error.code??error.message)&&!authorizationAttempted&&!snapshot.used){
          journal.staleObservationRetries??=[];
          // 연달아 바뀔 때만 불안정한 화면으로 본다. 작업 전체의 누적 횟수로 세면 칸이 많은 양식은 띄엄띄엄 세 번 바뀐 것만으로
          // 남은 칸을 두고 끝난다(2026-11-14 다우데이타 103칸: 6·31·37번째에 한 번씩 바뀐 뒤 63번째에서 종료).
          genericRequire(journal.staleObservationRetries.filter(row=>row.sequence>=sequence-3).length<3,'PC_GENERIC_PAGE_UNSTABLE');
          journal.staleObservationRetries.push({sequence,pageRevision:observation.pageRevision,writeDispatched:false});
          history.push(JSON.stringify({event:'page_changed_before_authorization',write_dispatched:false,instruction:'Use the newly observed controls; the previous action was not dispatched.'}));
          await persist('stale_observation_recheck');await snapshot.close();snapshot=null;continue;
        }
        // 모델이 지원서 밖으로 나가는 링크처럼 누르면 안 되는 것을 골랐다고 작업 전체를 멈추지 않는다(2026-11-13 토스 '보기' 링크).
        // 누르지 않은 채 "그건 쓰지 말고 남은 칸을 이어가라"고 알려 주고 계속한다. 같은 것을 되풀이해 고르면 그때 멈춘다.
        if(['PC_GENERIC_LINK_ORIGIN_CHANGED','PC_GENERIC_EXIT_REQUIRES_USER','PC_GENERIC_CONTROL_INTENT_UNKNOWN','PC_GENERIC_TYPED_VALUE_REQUIRED','PC_GENERIC_TYPED_UPLOAD_REQUIRED']
          .includes(error?.code??error?.message)&&!authorizationAttempted&&proposal.suggestion.action==='click'){
          const skipName=String(chosen?.name??'').slice(0,60);
          journal.skippedControls??=[];
          if(journal.skippedControls.filter(row=>row.name===skipName).length<2&&journal.skippedControls.length<8){
            journal.skippedControls.push({name:skipName,sequence,reason:error.code??error.message,writeDispatched:false});
            history.push(JSON.stringify({event:'validation_feedback',result:'control_not_usable',ref:proposal.suggestion.element_ref,write_dispatched:false,
              instruction:'Do not use this control: it leaves the application form or is not a form field. It was not clicked. Continue with the remaining form fields.'}));
            await persist('control_skipped');await snapshot.close();snapshot=null;continue;
          }
        }
        const field=coverage.field(snapshot,proposal.suggestion.element_ref);
        // 라디오의 행동 후보와 승인 원본이 다르면 클릭 전에 다른 관찰된 옵션을 재판단한다.
        // 원본 값을 바꾸거나 선택지를 대신 확정하지 않는다.
        if(error?.code==='WEB_ACTION_BOOLEAN_UNCONFIRMED'&&!materialResolved&&!authorizationAttempted&&
          field&&(chosen.valuePresent===false||snapshot.targets.get(chosen.ref)?.protocolBinding?.siteDefault===true||
            // 기본정보 라디오(윈스 병역구분 '비대상')처럼 실행기가 넣지 않았는데 사이트가 미리 골라 둔 선택도 같은 방식으로 재판단한다(2026-11-13).
            field.status==='existing_unverified'&&!field.operationId)&&
          (chosen.role==='radio'||chosen.type==='radio')){
          // 사이트가 미리 고른 기본 선택이 승인 원본과 다르면 같은 묶음의 다른 옵션을 재판단한다.
          journal.optionReconsiderations??=[];
          genericRequire(!journal.optionReconsiderations.some(row=>row.fieldKey===field.fieldKey&&row.progressVersion===progressVersion),
            'PC_GENERIC_OPTION_REQUIRES_USER');
          journal.optionReconsiderations.push({fieldKey:field.fieldKey,sequence,progressVersion,stateSha256:chosen.stateSha256,writeDispatched:false});
          const rejectedBinding=snapshot.targets.get(chosen.ref)?.protocolBinding;
          // 모델은 승인 원문을 보지 못해 틀린 선택지를 고를 수 있다(윈스 병역구분: 비대상→미필→비대상). 기본정보 라디오 묶음은
          // 거절될 때마다 이미 거절된 선택지를 뺀 나머지만 다시 보여 줘, 원문과 같은 선택지에 닿을 때까지 좁혀 간다.
          if((rejectedBinding?.siteDefault===true||rejectedBinding?.basic||field.status==='existing_unverified'&&!field.operationId)&&rejectedBinding?.name)
            journal.pendingOptionFocus={bindingName:rejectedBinding.name};
          history.push(JSON.stringify({event:'validation_feedback',result:'selected_option_does_not_match_approved_material',ref:chosen.ref,
            write_dispatched:false,instruction:'Do not click this option. Reconsider another observed option in the same field group using the approved material. Do not invent or change the original value.'}));
          await persist('option_reconsideration_pending');await snapshot.close();snapshot=null;continue;
        }
        // 승인 자료로 확인되지 않은 체크박스·라디오는 누르지 않고 미확정으로 남긴 채 다른 항목을 이어간다. 필수 항목도 작업을 끝내지 않고 사용자에게 묻는다
        // (2026-11-16 그리팅 Andar: 50칸을 채운 뒤 필수 체크 칸 하나 때문에 작업이 끝남). 아무것도 쓰지 않은 경우에만 해당한다.
        // 이미 골라져 있는 선택지를 다시 고르려던 경우도 같다(Andar '직전연봉 처우'의 '직접입력' 라디오).
        if(error?.code==='WEB_ACTION_BOOLEAN_UNCONFIRMED'&&!authorizationAttempted&&!snapshot.used&&field&&(!field.required||!!userInput?.take)&&
          (['checkbox','radio','switch'].includes(chosen.role)||['checkbox','radio'].includes(chosen.type))){
          coverage.resolution(snapshot,proposal.suggestion.element_ref,Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'}));
          journal.optionalNoMaterial??=[];
          genericRequire(journal.optionalNoMaterial.filter(row=>row.fieldKey===field.fieldKey&&row.cause==='WEB_ACTION_BOOLEAN_UNCONFIRMED').length<3,'PC_GENERIC_OPTIONAL_REVIEW_REPEATED');
          journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,writeDispatched:false,
            reason:'WEB_ACTION_MATERIAL_UNCERTAIN',cause:'WEB_ACTION_BOOLEAN_UNCONFIRMED'});
          history.push(JSON.stringify({event:'material_resolution',result:'optional_field_matching_deferred',ref:field.elementRef,write_dispatched:false,
            instruction:'Leave this optional checkbox unchanged. Continue with other fields. This field still requires review; it is not confirmed or absent.'}));
          await persist('optional_material_unavailable');await snapshot.close();snapshot=null;continue;
        }
        // 중앙이 고른 승인 파일의 용도·형식이 이 첨부 칸과 맞지 않으면(예: 사진 칸에 이력서) 넣지 않는다. 작업 전체를 끝내지 않고
        // 그 칸만 확인 필요로 남긴 채 다른 칸을 이어간다(2026-11-14 그리팅 다우데이타 '사진': 승인 파일에 사진이 없음).
        if(['PC_GENERIC_FILE_PURPOSE_UNCONFIRMED','PC_GENERIC_FILE_TYPE_MISMATCH'].includes(error?.code??error?.message)&&!authorizationAttempted&&!snapshot.used&&field&&
          chosen.valuePresent===false&&!(journal.optionalNoMaterial??[]).some(row=>row.fieldKey===field.fieldKey)){
          coverage.resolution(snapshot,proposal.suggestion.element_ref,{code:'WEB_ACTION_MATERIAL_UNCERTAIN'});
          journal.optionalNoMaterial??=[];
          journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,writeDispatched:false,reason:'WEB_ACTION_MATERIAL_UNCERTAIN',cause:error.code??error.message});
          history.push(JSON.stringify({event:'material_resolution',result:'optional_field_matching_deferred',ref:field.elementRef,write_dispatched:false,
            instruction:'No approved file fits this attachment field. Leave it empty. Continue with other fields. This field still requires review.'}));
          await persist('optional_material_unavailable');await snapshot.close();snapshot=null;continue;
        }
        // 어느 칸의 목록인지 알 수 없는 선택지를 직접 누르려던 경우(앞선 검색이 목록을 열어 둔 채 남음)도 작업을 끝내지 않는다. 아무것도 쓰지 않았으므로
        // 열린 목록을 닫고, 그 칸에 고르기(select) 동작을 쓰라고 알린 뒤 이어간다(2026-11-16 그리팅 다우데이타: 56칸을 채운 뒤 자격증명 목록의 선택지를 눌러 종료).
        if((error?.code??error?.message)==='PC_GENERIC_OPTION_CONTROL_UNCONFIRMED'&&!authorizationAttempted&&!snapshot.used){
          journal.optionControlRejections??=[];
          if(journal.optionControlRejections.length<8){
            journal.optionControlRejections.push({sequence,writeDispatched:false});
            await session.page.keyboard.press('Escape').catch(()=>{});
            history.push(JSON.stringify({event:'validation_feedback',result:'option_without_field',ref:proposal.suggestion.element_ref,write_dispatched:false,
              instruction:'This option is not tied to an observed field, so it was not clicked and the open list was closed. Use the select action on the field itself. If nothing with approved material remains, respond with done.'}));
            await persist('option_control_rejected');await snapshot.close();snapshot=null;continue;
          }
        }
        // 중앙이 '사용자가 해야 하는 동작'으로 거절한 글·선택 칸도 작업을 끝내지 않는다. 그 칸만 확인 필요로 남겨 사용자에게 묻고 다른 칸을 이어간다
        // (2026-11-16 그리팅 그린케미칼: 자소서 문항 글의 낱말 때문에 거절돼 41칸을 채운 뒤 작업이 끝남).
        if(error?.code==='WEB_ACTION_REQUIRES_USER'&&!authorizationAttempted&&!snapshot.used&&field&&!!userInput?.take&&
          ['fill','select'].includes(proposal.suggestion.action)&&chosen.valuePresent===false)
          error=Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'});
        // 필수 칸도 자료가 없거나 불확실하면 멈추지 않고 확인 필요로 표시한 뒤 다른 칸을 이어간다. 사용자가 앱 입력창에서 값을 준다(2026-11-13 사용자 결정).
        if(['WEB_ACTION_MATERIAL_MISSING','WEB_ACTION_MATERIAL_UNCERTAIN'].includes(error?.code)&&!authorizationAttempted&&!snapshot.used&&field&&
          (!field.required||!!userInput?.take)&&chosen.valuePresent===false){
          coverage.resolution(snapshot,proposal.suggestion.element_ref,error);
          journal.optionalNoMaterial??=[];
          genericRequire(!journal.optionalNoMaterial.some(row=>row.fieldKey===field.fieldKey),'PC_GENERIC_OPTIONAL_REVIEW_REPEATED');
          const uncertain=error.code==='WEB_ACTION_MATERIAL_UNCERTAIN';
          journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,writeDispatched:false,reason:error.code});
          history.push(JSON.stringify({event:'material_resolution',result:uncertain?'optional_field_matching_deferred':'no_approved_material_for_optional_field',ref:field.elementRef,write_dispatched:false,
            ...(uncertain?{instruction:'Leave this empty optional field unchanged. Continue with other fields. This field still requires review; it is not confirmed or absent.'}:{})}));
          await persist('optional_material_unavailable');await snapshot.close();snapshot=null;continue;
        }
        // 사이트가 미리 골라 둔 선택(라디오·체크)을 승인 원본과 비교하려 했는데 비교할 자료가 없으면, 선택을 바꾸지 않고
        // 확인 필요로 남긴 채 다른 항목을 이어간다. 작업 전체를 끝내지 않는다(2026-11-14 토스 '경력/신입': 대응하는 이력 칸이 없음).
        // 이미 든 값이 승인 값과 다르다고 중앙이 거절한 경우(WEB_ACTION_EXISTING_VALUE_CONFLICT)도 바꾸지 않고 확인 필요로 남긴다
        // (2026-11-14 그리팅 다우데이타: 사이트 기본 선택이 든 선택 목록 때문에 작업이 끝남).
        if(['WEB_ACTION_MATERIAL_MISSING','WEB_ACTION_MATERIAL_UNCERTAIN','WEB_ACTION_EXISTING_VALUE_CONFLICT'].includes(error?.code)&&!authorizationAttempted&&!snapshot.used&&field&&
          chosen.valuePresent===true&&!field.operationId&&
          // 이미 값이 있는 선택 목록도 같다(2026-11-14 그리팅: 화면 언어 고르기 '한국어'에 맞는 자료가 없어 작업이 끝남).
          (['radio','checkbox'].some(kind=>chosen.role===kind||chosen.type===kind)||chosen.role==='combobox'||chosen.tag==='select')&&
          !(journal.optionalNoMaterial??[]).some(row=>row.fieldKey===field.fieldKey)){
          coverage.resolution(snapshot,proposal.suggestion.element_ref,error.code==='WEB_ACTION_EXISTING_VALUE_CONFLICT'?
            Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'}):error);
          journal.optionalNoMaterial??=[];
          journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,writeDispatched:false,
            reason:error.code==='WEB_ACTION_EXISTING_VALUE_CONFLICT'?'WEB_ACTION_MATERIAL_UNCERTAIN':error.code,cause:error.code==='WEB_ACTION_EXISTING_VALUE_CONFLICT'?'EXISTING_VALUE_CONFLICT':'PRESELECTED_CHOICE'});
          history.push(JSON.stringify({event:'material_resolution',result:'preselected_choice_left_unchanged',ref:field.elementRef,write_dispatched:false,
            instruction:'No approved material matches this preselected option. Leave it unchanged and do not review it again. Continue with the other fields.'}));
          await persist('preselected_choice_unavailable');await snapshot.close();snapshot=null;continue;
        }
        // 위 경우에 들지 않는 자료 없음·불확실(이미 채운 칸이나 이미 한 번 넘긴 칸을 모델이 다시 고른 경우)도 작업 전체를 끝내지 않는다.
        // 허가 전이라 아무것도 쓰지 않았으므로 그대로 두고 다른 칸을 이어가게 한다. 같은 칸에서 세 번째면 그때 멈춘다
        // (2026-11-14 그리팅 다우데이타: 57번째 판단의 자료 없음 한 번으로 62칸을 남기고 종료. 87번째에는 이미 든 값과 다르다는 거절로 종료).
        if(['WEB_ACTION_MATERIAL_MISSING','WEB_ACTION_MATERIAL_UNCERTAIN','WEB_ACTION_EXISTING_VALUE_CONFLICT'].includes(error?.code)&&!authorizationAttempted&&!snapshot.used&&userInput?.take){
          const leaveKey=field?.fieldKey??proposal.suggestion.element_ref;journal.materialLeftAsIs??=[];
          if(journal.materialLeftAsIs.filter(row=>row.key===leaveKey).length<2){
            journal.materialLeftAsIs.push({key:leaveKey,sequence,writeDispatched:false,reason:error.code});
            history.push(JSON.stringify({event:'material_resolution',result:'left_unchanged',ref:proposal.suggestion.element_ref,write_dispatched:false,
              instruction:'No approved material resolves for this control now. Leave it exactly as it is and do not choose it again. Continue with the other fields.'}));
            await persist('material_left_unchanged');await snapshot.close();snapshot=null;continue;
          }
        }
        // 비어 있는 선택 칸이 다른 요소에 가려져 누를 수 없으면(허가 전) 건드리지 않고 미확정으로 남긴 채 다른 항목을 이어간다. 필수 항목은 계속 멈춘다.
        if((error?.code??error?.message)==='PC_GENERIC_TARGET_OCCLUDED'&&!authorizationAttempted&&field&&!field.required&&chosen.valuePresent===false&&
          !(journal.optionalNoMaterial??[]).some(row=>row.fieldKey===field.fieldKey)){
          coverage.resolution(snapshot,proposal.suggestion.element_ref,Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'}));
          journal.optionalNoMaterial??=[];
          journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,writeDispatched:false,
            reason:'WEB_ACTION_MATERIAL_UNCERTAIN',cause:'PC_GENERIC_TARGET_OCCLUDED'});
          history.push(JSON.stringify({event:'material_resolution',result:'optional_field_matching_deferred',ref:field.elementRef,write_dispatched:false,
            instruction:'This optional control could not be reached. Leave it unchanged and continue with other fields. It still requires review; it is not confirmed or absent.'}));
          await persist('optional_target_unreachable');await snapshot.close();snapshot=null;continue;
        }
        // 실행기는 실패한 동작도 로컬 영수증에 남긴다. 이 부정 결과를 중앙에
        // 먼저 전달해야 뒤의 중단 보고가 ACK 누락으로 거절되지 않는다. 사이트 동작은 재실행하지 않는다.
        const failedReceipt=receipts.at(-1);
        if(failedReceipt?.status==='needs_review'&&!(journal.acknowledgedOperations??[]).includes(failedReceipt.operationId)){
          try{await acknowledgeReceipt(failedReceipt);await persist('failed_receipt_acknowledged');}
          catch(reportError){const code=reportError?.code??reportError?.message;
            journal.receiptReportFailure={errorCode:/^(?:PC|WEB|INPUT)_[A-Z_]{1,100}$/.test(code??'')?code:'PC_INPUT_RECEIPT_UNCONFIRMED',
              status:Number.isSafeInteger(reportError?.status)?reportError.status:null};}
        }
        // 실행권을 받은 직후 화면이 바뀌어 동작을 시작하지 않았으면 작업을 끝내지 않는다. 실패 영수증을 중앙이 받았을 때만 화면을 다시 읽어 이어간다.
        // 연달아 세 번이면 불안정한 화면으로 보고 멈춘다.
        if(['PC_GENERIC_PAGE_CHANGED','PC_GENERIC_ELEMENT_CHANGED'].includes(error?.code??error?.message)&&!snapshot.used&&failedReceipt?.status==='needs_review'&&
          failedReceipt.writeAttempted===false&&failedReceipt.pageRevision===observation.pageRevision&&failedReceipt.elementRef===proposal.suggestion.element_ref&&
          (journal.acknowledgedOperations??[]).includes(failedReceipt.operationId)&&!journal.receiptReportFailure){
          journal.staleObservationRetries??=[];
          genericRequire(journal.staleObservationRetries.filter(row=>row.sequence>=sequence-3).length<3,'PC_GENERIC_PAGE_UNSTABLE');
          journal.staleObservationRetries.push({sequence,pageRevision:observation.pageRevision,writeDispatched:false,afterAuthorization:true});
          history.push(JSON.stringify({event:'page_changed_before_dispatch',write_dispatched:false,instruction:'Use the newly observed controls; the previous action was not dispatched.'}));
          await persist('stale_observation_recheck');await snapshot.close();snapshot=null;continue;
        }
        // 단추형 선택 칸에서 승인 값과 같은 선택지를 찾지 못했으면(아무것도 고르지 않았다) 작업을 끝내지 않는다. 열린 목록을 닫고
        // 그 칸은 확인 필요로 남겨 다람쥐가 묻게 한 뒤 다른 칸을 이어간다(2026-11-14 토스 '채용 공고를 접한 경로').
        if((error?.code??error?.message)==='PC_GENERIC_OPTION_REQUIRES_USER'&&proposal.suggestion.action==='select'&&failedReceipt?.status==='needs_review'&&
          !journal.receiptReportFailure&&(journal.optionMismatchSkips??[]).length<40){
          const field=coverage.field(snapshot,proposal.suggestion.element_ref);
          if(field){
            await session.page.keyboard.press('Escape').catch(()=>{});
            // 검색형 입력 칸에는 넣었던 검색어가 남는다. 고른 것이 없으므로 검색어를 지워 빈 칸으로 되돌린다.
            if(['input','textarea'].includes(chosen?.tag)){
              const handle=snapshot.targets.get(proposal.suggestion.element_ref)?.handle;
              await handle?.fill('',{timeout:5000}).catch(()=>{});await session.page.keyboard.press('Escape').catch(()=>{});
            }
            coverage.resolution(snapshot,proposal.suggestion.element_ref,Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'}));
            journal.optionMismatchSkips??=[];journal.optionMismatchSkips.push({fieldKey:field.fieldKey,sequence,writeDispatched:false,
              ...(Array.isArray(error?.seenOptions)?{seenOptions:error.seenOptions.slice(0,12)}:{})});
            history.push(JSON.stringify({event:'validation_feedback',result:'option_not_found_for_approved_value',ref:proposal.suggestion.element_ref,write_dispatched:false,
              instruction:'No option equal to the approved value was found, so nothing was selected. Leave this field unchanged; the person will choose it. Continue with the other fields.'}));
            await persist('option_mismatch_deferred');await snapshot.close();snapshot=null;continue;
          }
        }
        // 승인 값의 형식이 칸과 맞지 않아 넣지 못한 빈 칸은 작업을 끝내지 않고 확인 필요로 남긴다. 사용자가 말풍선에서 값을 준다.
        // (2026-11-14 토스 재직 기간: 지원 이력은 연-월까지만 있고 칸은 년·월·일을 받는다.) 허가 전에 거절된 것이라 사이트에 보낸 것은 없다.
        if(['PC_GENERIC_DATE_REQUIRES_REVIEW','PC_GENERIC_NATIVE_CONSTRAINT_MISMATCH'].includes(error?.code??error?.message)&&!authorizationAttempted&&
          !!userInput?.take&&field&&chosen.valuePresent===false&&!(journal.optionalNoMaterial??[]).some(row=>row.fieldKey===field.fieldKey)){
          coverage.resolution(snapshot,proposal.suggestion.element_ref,Object.assign(new Error('WEB_ACTION_MATERIAL_UNCERTAIN'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'}));
          journal.optionalNoMaterial??=[];
          journal.optionalNoMaterial.push({fieldKey:field.fieldKey,elementRef:field.elementRef,sequence,writeDispatched:false,
            reason:'WEB_ACTION_MATERIAL_UNCERTAIN',cause:error.code??error.message});
          history.push(JSON.stringify({event:'material_resolution',result:'value_format_not_accepted',ref:field.elementRef,write_dispatched:false,
            instruction:'The approved value does not fit this field format, so nothing was entered. Leave this field unchanged; the person will provide it. Continue with other fields.'}));
          await persist('value_format_deferred');await snapshot.close();snapshot=null;continue;
        }
        throw error;
      }
      if(receipt.materialRef){
        try{for(const item of receipt.fileMaterials??[{materialRef:receipt.materialRef}]){
          const expected=await genericReadbackExpectation(snapshot,receipt,knownMaterials.get(item.materialRef));
          if(expected){expected.fieldKey=coverage.field(snapshot,receipt.selection?.controlledElementRef??receipt.elementRef)?.fieldKey;
            expected.sourceRevision=knownMaterials.get(item.materialRef)?.revision;
            journal.readbackExpectations??=[];journal.readbackExpectations.push(expected);}}}
        catch{journal.readbackCaptureIncomplete=true;}
      }
      if(!['done','needs_user_input'].includes(receipt.action)) {
        await persist('receipt_pending');
        if(clickTargetSha256&&receipt.writeAttempted&&!receipt.alreadyMatched&&!receipt.saveRequested)
          journal.clickProgress.dispatches.push({targetSha256:clickTargetSha256,operationId:receipt.operationId,sequence});
        if(receipt.saveRequested&&protocol?.state.recovery){
          journal.readbackExpectations??=[];journal.readbackExpectations.push(...protocol.recoveryExpectations(receipt.operationId));
        }
        // 선택지 대응표로 고른 칸은 사이트에 저장될 선택지 글자로 기록한다(원문 해시는 그대로).
        {const known=knownMaterials.get(receipt.materialRef),projected=genericOptionProjections.get(receipt);
          await context.protocol?.record(snapshot,receipt,known&&projected?{...known,text:projected}:known);}
        await coverage.receipt(snapshot,receipt);
        const material=knownMaterials.get(receipt.materialRef);
        recordGenericSourceBinding(journal,receipt,material);
        // 화면 대조·출처 기록은 전송 결과와 분리한다. ACK 장애 뒤에도 같은 입력을 반복하지 않는다.
        await persist('action_verified_locally');
        await acknowledgeReceipt(receipt);
        await persist('action_verified');
      }
      if(['done','needs_user_input'].includes(receipt.action)){
        journal.completion=await inspectGenericCompletion({snapshot,expectations:currentMrsCompletionExpectations(journal,receipts),approvedMaterials,coverage});
        journal.completion.coverage=coverage.summary();
        journal.completion.blocked||=!genericCoverageSaveReady(journal.completion.coverage);sourceGroupCompletion(journal.completion,journal,approvedMaterials);
      }
      history.push(actionHistory(receipt,chosen));
      await snapshot.close();snapshot=null;
      // 클릭으로 열린 새 창은 닫지 않고 작업 창으로 삼는다. 그 창이 닫히면 반복문 처음에서 이 창으로 돌아온다.
      const opened=policy?.takePopup?.();
      if(opened&&!opened.isClosed()){
        pageStack.push(session.page);session.page=opened;await opened.bringToFront().catch(()=>{});
        await installRuntime();
        history.push(JSON.stringify({event:'new_window_opened',instruction:'The click opened a new window. Continue in this window. If it asks for login, identity verification or terms consent, the user completes it.'}));
        await persist('observing');continue;
      }
      if(receipt.readOnlyStepNavigation){
        await protocol.advanceReadOnly(receipt);await installRuntime();
        history.push(JSON.stringify({event:'saved_stage_opened_without_write',instruction:'The previous step was already saved and unchanged. Continue with the newly observed stage. Do not repeat previous inputs or uploads.'}));
        await persist('observing');continue;
      }
      if(receipt.stepSaveRequested){
        genericRequire(protocol?.advance&&openReadback&&!journal.readbackCaptureIncomplete,'PC_GENERIC_MRS_STEP_SAVE_UNCONFIRMED');
        await persist('step_readback_pending');
        const readback=await verifyGenericMrsStepReadback({sourcePage:session.page,state:protocol.state,check,
          openReadback:args=>openReadback({...args,signal:localSignal})});
        journal.stepReadbacks??=[];journal.stepReadbacks.push({operationId:receipt.operationId,pageUrl:observation.pageUrl,readback});
        await protocol.advance(readback,receipt);
        // 승인 칸은 맞게 저장됐지만 나머지 양식의 비교값이 달랐던 단계는 멈추지 않고 알린다(ADR-0173).
        for(const warning of (journal.readbackWarnings??[]).filter(row=>!row.notified)){warning.notified=true;
          notify('applying',`${warning.step}단계는 저장했어요. 넣은 값은 맞지만 그 밖의 항목 표기가 저장 전과 달라 확인 필요로 남기고 이어갑니다.`);}
        // 새 단계의 기준 상태를 기존 읽기 정책 아래에서 받은 뒤 정책을 교체한다.
        await installRuntime();
        history.push(JSON.stringify({event:'step_draft_readback_verified',instruction:'The previous step was saved and read back. Keep its inputs and uploads. Continue only with the current step.'}));
        await persist('observing');continue;
      }
      if(receipt.saveRequested||['done','needs_user_input'].includes(receipt.action)) {
        const status=receipt.saveRequested?'save_requested_unverified':receipt.action==='done'?'model_stopped_unverified':'needs_user_input';
        await persist(status);
        let readback;
        if(receipt.saveRequested&&openReadback&&journal.readbackExpectations?.length){
          await policy.close();await persist('readback_pending');
          try{readback=await verifyGenericReadback({sourcePage:session.page,expectations:appliedMrsReadbackExpectations(journal,receipts),
            openReadback,context,signal:localSignal,assertPublicUrl});
            if(journal.readbackCaptureIncomplete||journal.readbackExpectations.length!==receipts.reduce((sum,row)=>sum+(row.fileMaterials?.length??(row.materialRef?1:0)),0)+(protocol?.state.recovery?.entries.length??0))
              readback.status='partial';
          }catch(error){journal.readbackErrorCode=/^PC_[A-Z_]+$/.test(error.message)?error.message:'PC_GENERIC_READBACK_UNCONFIRMED';}
          if(readback)journal.readback=readback;
          await persist(status);
        }
        stopHeartbeat();
        await transport.result(device,job,{programId:program.id,status,receipts,submissionAuthorized:false,
          ...(readback?{readback}:{}),...(journal.completion?{completion:journal.completion}:{})},localSignal);
        if(!receipt.saveRequested)await preserve(status);
        notify('needs_review',readback?.status==='verified'?'입력한 자료를 새 연결에서 다시 확인했어요. 지원서 전체의 누락 항목은 확인이 필요합니다.':
          status==='save_requested_unverified'?'임시저장을 요청했어요. 저장된 값과 첨부 중 확인하지 못한 항목이 있어요.':'자동 입력을 멈췄어요. 남은 항목과 결과를 확인해 주세요.');
        if(preserved)notify('paused_unsaved','현재 지원서 화면과 입력을 이 앱에 잠시 보관했어요. 웹의 이어가기에서 기존 값을 확인한 뒤 남은 작업을 진행할 수 있습니다. 앱을 종료하면 미저장 화면은 사라집니다.');
        return {status,receipts,...(readback?{readback}:{}),livePaused:preserved,submissionAuthorized:false};
      }
    }
    throw new AgentError('PC_INPUT_ACTION_LIMIT');
  } catch(error) {
    // 결과 보고가 작업을 needs_review로 바꾼 뒤 늦게 도착한 heartbeat 응답은
    // 유효한 중단이다. 이를 실행 취소로 해석해 보관한 미저장 창을 닫지 않는다.
    stopHeartbeat();
    // 시험 전용 진단: 단계 모드에서만 PC_ 코드가 아닌 실행기 오류의 앞부분을 남긴다.
    if(process.env.JOBIS_STEP_AUTOMATION==='1')globalThis.__jobisRunnerError=String(error?.stack??error).slice(0,1500);
    if(transportUnavailable(error))unavailableFailure=error;
    // 시험 실행에서만: 오류 코드로 바뀌기 전의 실제 오류를 남긴다(값은 담지 않는다).
    if(process.env.JOBIS_DEBUG_PAGE==='1')globalThis.__jobisLastFailure=String(error?.stack??error).slice(0,1500);
    const reason=stalled?'PC_INPUT_STALLED':waitTimedOut?'PC_INPUT_WAIT_TIMEOUT':genericActionFailureCode(error);
    // 보고 API도 장애일 수 있으므로 원격 보고보다 먼저 쓰기 차단·숨김·로컬 보존을 끝낸다.
    if(transportUnavailable(error))await preserve(reason);
    if(journal&&coverage){
      if(snapshot)try{journal.completion=await inspectGenericCompletion({snapshot,expectations:currentMrsCompletionExpectations(journal,receipts),approvedMaterials,coverage});}catch{}
      journal.completion??={schemaVersion:'generic-completion.v1',blocked:false,approvedFileCount:approvedMaterials.filter(item=>item.kind==='file').length,
        missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[]};
      journal.completion.coverage=coverage.summary();
      journal.completion.blocked||=!genericCoverageSaveReady(journal.completion.coverage);sourceGroupCompletion(journal.completion,journal,approvedMaterials);
    }
    if(journal){journal.errorCode=reason;
      const cause=error?.cause?.message??error?.code??error?.message;
      if(/^(?:PC|WEB|INPUT|MATERIAL)_[A-Z_]{1,100}$/.test(cause??''))journal.failureCauseCode=cause;
      // 코드가 없는 일반 오류는 원인을 알 수 없어 문구 첫 줄만 남긴다. 주소는 지우고 160자로 자른다(입력값·개인정보 없음).
      else if(cause)journal.failureDetail=String(cause).split('\n')[0].replace(/https?:\/\/\S+/g,'<url>').replace(/[A-Za-z]:\\\S+/g,'<path>').slice(0,160);
      // 코드 없는 오류는 어디서 났는지(파일 이름과 줄 번호만)도 남긴다. 경로·값은 남기지 않는다.
      if(journal.failureDetail&&typeof error?.stack==='string')journal.failureWhere=error.stack.split('\n').slice(1,7)
        .map(line=>line.trim().replace(/\(?(?:file:\/\/\/|[A-Za-z]:[\\/])[^)\s]*[\\/]/g,'').replace(/[()]/g,'').slice(0,70)).slice(0,6).join(' < ');
      await persist('needs_review').catch(()=>{});}
    let reported=false;
    if(journal?.completion&&!localSignal.aborted){
      try{await transport.result(device,job,{programId:journal.programId,status:'needs_review',receipts,submissionAuthorized:false,
        errorCode:reason,completion:journal.completion},localSignal);reported=true;}catch(reportError){
        const code=reportError?.code??reportError?.message;
        journal.resultReportFailure={errorCode:/^(?:PC|WEB)_[A-Z_]{1,100}$/.test(code??'')?code:'PC_INPUT_RESULT_REPORT_UNCONFIRMED',
          status:Number.isInteger(reportError?.status)?reportError.status:null};
        await persist('needs_review').catch(()=>{});
      }
    }
    if(!reported&&!localSignal.aborted){
      // 기존 failed 계약이 허용하는 접두로 바꾸되 실제 실패 종류를 버리지 않는다.
      const eventCode=/^PC_GENERIC_[A-Z_]{1,45}$/.test(reason)?reason.replace('PC_GENERIC_','PC_INPUT_'):
        reason.startsWith('PC_GENERIC_')?'PC_INPUT_ACTION_UNCONFIRMED':reason;
      await jobs.event(device,job,'failed',{errorCode:eventCode}).catch(()=>{});
    }
    if(!preserved)await preserve(reason);
    notify('needs_review',reason==='PC_INPUT_MODEL_CONTEXT_EXCEEDED'?'양식이나 자료 정보가 모델 처리 범위를 넘어 멈췄어요. 항목을 줄이거나 입력·첨부를 반복하지 않습니다.':
      reason==='PC_INTERACTION_REVIEW_REQUIRED'?'직접 수정한 내용이 기존 승인 자료와 달라 자동 입력을 멈췄어요. 수정 내용은 보존하며 덮어쓰거나 저장을 반복하지 않습니다.':
      reason==='PC_INPUT_TOKENIZER_UNAVAILABLE'?'모델 입력 분량을 확인하지 못해 멈췄어요. 입력·첨부를 반복하지 않습니다.':
      reason==='PC_INPUT_MATERIAL_REQUEST_TOO_LARGE'?'비교할 자료 설명이 한 번에 보낼 수 있는 크기를 넘었어요. 자료를 잘라 진행하지 않고 멈췄습니다.':
      reason==='PC_INPUT_MATERIAL_UNCERTAIN'?'어떤 승인 자료를 이 항목에 넣을지 확정하지 못했어요. 해당 항목은 입력하지 않았으며 완료한 입력·첨부는 반복하지 않습니다.':
      reason==='PC_INPUT_SOURCE_RECORD_UNCERTAIN'?'이 학력·경력 묶음에 어떤 승인 이력을 넣을지 확정하지 못했어요. 다른 이력과 섞거나 완료한 입력을 반복하지 않고 멈췄습니다.':
      reason==='PC_GENERIC_SOURCE_INSTRUCTIONS_UNCONFIRMED'?'이력의 입력 순서와 양식 안내를 모두 확인하지 못해 멈췄어요. 순서를 추측하거나 완료한 입력을 반복하지 않습니다.':
      reason==='PC_GENERIC_CLICK_NO_PROGRESS'?'같은 항목을 눌러도 화면이나 선택 상태가 달라지지 않아 멈췄어요. 완료한 입력·첨부를 반복하거나 임시저장을 자동으로 진행하지 않습니다.':
      reason==='PC_INPUT_WAIT_TIMEOUT'?'로그인이나 입력을 15분 동안 기다렸지만 진행되지 않아 멈췄어요. 지원서 화면은 보관했고, 이어가기로 다시 시작할 수 있습니다.':
      reason==='PC_INPUT_STALLED'?'5분 동안 진행이 없어 멈췄어요. 완료한 입력을 반복하지 않습니다.':
      reason==='PC_GENERIC_UNREAD_FRAME'?'확인할 수 없는 다른 출처의 입력 영역이 있어 저장을 멈췄어요. 현재 입력은 보존했습니다.':
      reason==='PC_GENERIC_INCOMPLETE_FORM'?`입력·첨부 확인이 필요한 항목이 있어 저장을 멈췄어요: ${
      [...journal.completion.missingRequired,...journal.completion.mismatchedApproved,...journal.completion.pendingUploads,
        ...journal.completion.unresolvedFiles.filter(row=>row.approvedCandidateCount>0),
        ...journal.completion.coverage.items.filter(row=>['unprocessed','ambiguous','existing_unverified'].includes(row.status)||row.status==='unavailable'&&row.required),
        ...(journal.completion.remainingSourceRecords?.length?[{label:`반복 입력할 승인 이력 ${journal.completion.remainingSourceRecords.length}개`}]:[])].slice(0,4).map(row=>row.label||'이름 없는 항목').join(', ')}.`:
      '작업을 멈추고 현재 결과를 보존했어요. 완료한 입력·첨부를 반복하지 않습니다.');
    if(preserved)notify('paused_unsaved',journal?.failureCauseCode==='PC_LOGIN_EXPIRED'
      ?'채용 사이트 로그인이 만료됐어요. 현재 입력은 보관 중이며 서버 저장은 아직 확인되지 않았습니다. 로그인 연결 후 남은 입력을 이어가 주세요.'
      :'입력을 반복하지 않고 현재 지원서 화면을 잠시 보관했어요. 앱을 종료하기 전에 이어가기에서 기존 값을 확인해 주세요. 서버 저장은 아직 확인되지 않았습니다.');
    else notify('needs_review','작업 기록을 보존했어요. 현재 브라우저 화면은 닫히며, 서버에 저장되지 않은 값은 유지되지 않을 수 있습니다. 자동으로 다시 입력하지 않습니다.');
    throw error;
  } finally {
    stopHeartbeat();signal?.removeEventListener('abort',abort);
    await snapshot?.close().catch(()=>{});await policy?.close().catch(()=>{});
    if(!preserved){
      await coverage?.close();await session?.close().catch(()=>{});
      if(journal?.pause){journal.pause={...journal.pause,state:'closed',browserPreserved:false,resumeAuthorized:false,
        closedReason:localSignal.aborted?'cancelled_or_app_closed':'execution_ended',closedAt:Date.now()};await store.write(key,journal).catch(()=>{});}
    }
  }
}
