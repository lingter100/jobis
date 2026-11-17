import { createHash } from 'node:crypto';
import { AgentError } from './agent-client.mjs';
import { setTimeout as wait } from 'node:timers/promises';
import { genericNetworkProgress } from './generic-network-progress.mjs';
import { createGenericRedirectGuard } from './generic-redirect-guard.mjs';
import { contextRedirectGuard } from '../../../services/runner/src/redirect-guard.ts';
import { createGenericEntryNavigation,genericEntryNavigationPending } from './generic-entry-navigation.mjs';

export const genericHash = value => createHash('sha256').update(value).digest('hex');
export const genericDigest = value => genericHash(JSON.stringify(value));
/** 중앙과 공유하는 계획 해시만 키를 재귀 정렬한다. 기존 관찰/자료 해시는 바꾸지 않는다. */
export function genericPlanDigest(value) {
  const ordered = item => {
    if(Array.isArray(item))return item.map(ordered);
    if(item!==null && typeof item==='object')return Object.fromEntries(Object.keys(item).sort().map(key=>[key,ordered(item[key])]));
    genericRequire(item===null || ['string','boolean'].includes(typeof item) || Number.isSafeInteger(item),'PC_GENERIC_PLAN_INVALID');
    return item;
  };
  return genericHash(JSON.stringify(ordered(value)));
}
export const genericRequire = (ok, code) => { if (!ok) throw new AgentError(code); };
export const GENERIC_RISK = /최종\s*(?:제출|지원)|제출|지원\s*완료|결제|삭제|동의|서약|비밀번호|인증\s*(?:번호|코드)|보안\s*문자|주민\s*등록|\bsubmit\b|\bpurchase\b|\bcheckout\b|\bdelete\b|\bconsent\b|\bpassword\b|\bcaptcha\b|\baccept all\b/i;
export const GENERIC_DRAFT = /임시\s*저장|\bsave\s+(?:a\s+)?draft\b/i;
// 모달 닫기와 구분한다. 작성 종료는 입력·저장 검증 작업의 자동 행동이 아니다.
export const GENERIC_LEAVE_FORM = /저장\s*(?:후|하고)\s*나가기|로그\s*아웃|작성\s*중단|\bsave\s*(?:and|&)\s*(?:exit|close|leave)\b|\blog\s*out\b|\bsign\s*out\b/i;
const actions = new Set(['click','fill','select','check','upload','done','needs_user_input']);
const leases = new WeakSet();
const publicAssetTypes = new Set(['script','stylesheet','image','font','media','manifest']);

export function approvedPageAsset(request, allowedOrigin) {
  if(request.method()!=='GET'||request.isNavigationRequest())return false;
  try{
    if(genericFrameOrigin(request.frame())!==allowedOrigin)return false;
    if(publicAssetTypes.has(request.resourceType()))return true;
    // 로딩 애니메이션의 wasm은 fetch로 받는다. 외부 조회 API 전체를 허용하지 않는다.
    const url=new URL(request.url());
    return request.resourceType()==='fetch'&&!request.redirectedFrom()&&url.origin==='https://cdn.jsdelivr.net'&&
      !url.username&&!url.password&&!url.search&&!url.hash&&
      /^\/npm\/@lottiefiles\/dotlottie-web@[0-9]+\.[0-9]+\.[0-9]+\/dist\/dotlottie-player\.wasm$/.test(url.pathname);
  }catch{return false;}
}

/** 알려진 측정 전송은 계속 차단한다. 입력/저장 요청으로 승인하거나 그 실패로 오인하지 않는다. */
/** 약속이 정한 시간 안에 끝나지 않으면 대체값을 쓴다. 원래 작업은 취소하지 않는다. */
export async function genericWithin(promise,ms,fallback){
  let timer;
  try{return await Promise.race([Promise.resolve(promise),new Promise(resolve=>{timer=setTimeout(()=>resolve(fallback),ms);})]);}
  finally{clearTimeout(timer);}
}

/** 시험 전용 진단(JOBIS_DEBUG_PAGE=1): 막은 쓰기 요청의 방법·출처·경로(숫자 가림)·본문 크기만 남긴다. 본문·쿼리·인증은 남기지 않는다. */
function debugBlocked(reason,request,payload){
  if(process.env.JOBIS_DEBUG_PAGE!=='1')return;
  try{const url=new URL(request.url());
    (globalThis.__jobisBlockedRequests??=[]).push({reason:String(reason).slice(0,80),method:request.method(),origin:url.origin,
      path:url.pathname.replace(/[0-9]{3,}/g,'N').slice(0,90),bytes:payload?.length??0,type:request.resourceType(),at:Date.now()});
    if(globalThis.__jobisBlockedRequests.length>60)globalThis.__jobisBlockedRequests.shift();
  }catch{}
}

export function blockedGenericTelemetry(request,allowedOrigin){
  if(request.method()!=='POST'||request.isNavigationRequest()||request.redirectedFrom()||!['fetch','xhr','ping'].includes(request.resourceType()))return false;
  try{
    const url=new URL(request.url());
    if(url.protocol!=='https:'||url.port||url.username||url.password||url.origin===allowedOrigin||
      genericFrameOrigin(request.frame())!==allowedOrigin)return false;
    return /^o[0-9]+\.ingest\.(?:us\.|de\.)?sentry\.io$/.test(url.hostname)&&/^\/api\/[0-9]+\/envelope\/$/.test(url.pathname)||
      ['www.google-analytics.com','www.google.com'].includes(url.hostname)&&url.pathname==='/g/collect'||
      // 채용 사이트가 화면 이동 때 보내는 광고·사용 측정(2026-11-12 토스 공고 화면에서 확인).
      ['api.amplitude.com','api2.amplitude.com'].includes(url.hostname)&&['/2/httpapi','/batch'].includes(url.pathname)||
      url.hostname==='px.ads.linkedin.com'||
      // 그리팅 채용 양식의 사용 측정. 단추를 누를 때마다 나가며, 이것 하나로 '항목 추가'·'지원하기' 클릭이 실패로 끝났다
      // (2026-11-15 오피앤 진입, 다우데이타 교육이수사항 '항목 추가').
      url.hostname==='ingest.greetinghr.com'&&url.pathname==='/v1/track'||
      // 구글 광고 측정. 입력칸을 옮길 때마다 본문 없이 나간다.
      url.hostname==='www.google.com'&&/^\/(?:rmkt|ccm)\/collect(?:\/|$)/.test(url.pathname)||
      /^(?:[a-z0-9-]+\.)*doubleclick\.net$/.test(url.hostname);
  }catch{return false;}
}

/** 다른 출처의 미리 받기(preload·prefetch)는 보내지 않되, 입력·저장 요청의 실패로 세지 않는다. 실제 스크립트·이미지 요청은 따로 판단한다. */
export function blockedGenericPrefetch(request,allowedOrigin){
  if(request.method()!=='GET'||request.isNavigationRequest()||request.redirectedFrom()||request.resourceType()!=='other')return false;
  try{
    const url=new URL(request.url());
    return url.protocol==='https:'&&url.origin!==allowedOrigin&&genericFrameOrigin(request.frame())===allowedOrigin;
  }catch{return false;}
}

/** 입력 전 공고 화면을 만드는 공개 조회만 허용한다. 다른 출처로 로그인 정보나 자료를 보내지 않는다. */
async function publicEntryRead(request, allowedOrigin) {
  if(request.method()!=='GET'||request.isNavigationRequest()||!['xhr','fetch'].includes(request.resourceType()))return false;
  try{
    if(genericFrameOrigin(request.frame())!==allowedOrigin)return false;
    const headers=await request.allHeaders();
    const publicHeaders=new Set(['accept','accept-encoding','accept-language','cache-control','connection','host',
      'origin','pragma','referer','user-agent','priority','dnt','upgrade-insecure-requests']);
    return Object.entries(headers).every(([name,value])=>publicHeaders.has(name.toLowerCase())||name.toLowerCase().startsWith('sec-')||
      name.toLowerCase()==='x-requested-with'&&value==='XMLHttpRequest'||
      name.toLowerCase()==='prefix'&&value===new URL(allowedOrigin).hostname);
  }catch{return false;}
}

export function genericIrreversibleUrl(url){
  if(/(?:^|[/_-])(?:submit|finalize|purchase|checkout|delete|consent|logout)(?:$|[/_.?-])/i.test(url.pathname))return true;
  return [...url.searchParams].some(([name,value])=>{
    const key=name.toLowerCase().replace(/[^a-z]/g,''),word=value.toLowerCase();
    if(/^(?:final|isfinal|finalsubmit|finalsubmission|issubmitted|submitted|submit)$/.test(key))
      return !['false','0','','draft','temporary','null'].includes(word);
    return /^(?:action|operation|command|method|mode|status)$/.test(key)&&
      /^(?:submit|submitted|final|finalize|finalized|purchase|checkout|delete|consent|logout|apply)$/.test(word);
  });
}

export function genericOrigin(value, allowLoopbackForTest = false) {
  const url = new URL(value);
  genericRequire(!url.username && !url.password && (url.protocol === 'https:' ||
    allowLoopbackForTest && url.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname)), 'PC_GENERIC_ORIGIN_INVALID');
  return url.origin;
}

export function validateGenericAction(action, observation) {
  genericRequire(action && Object.keys(action).sort().join(',') === 'action,element_ref' &&
    actions.has(action.action), 'PC_GENERIC_ACTION_INVALID');
  const terminal = ['done','needs_user_input'].includes(action.action);
  genericRequire(terminal ? action.element_ref === null : observation.elements.some(e => e.ref === action.element_ref), 'PC_GENERIC_TARGET_UNKNOWN');
  return action;
}

/** 실행기가 사용할 네트워크 권한은 이 정책이 발급한 일회성 객체여야 한다. */
export function assertGenericLease(lease, plan) {
  genericRequire(leases.has(lease) && lease.requestSha256 === genericPlanDigest(plan), 'PC_GENERIC_NETWORK_LEASE_REQUIRED');
}

/**
 * 요청 검사 범위(ADR-0167). 기본은 "제출만 막기"다: 값을 넣거나 고르는 동안, 또는 동작 사이에 페이지가 스스로 보내는 요청
 * (자동 저장·검증·통계)은 일반 브라우저처럼 내보내고, 되돌릴 수 없는 주소와 "누르기" 동작이 일으킨 쓰기만 검사한다.
 * JOBIS_REQUEST_GUARD=strict로 실행하면 모든 쓰기를 건별 허가로 검사하던 이전 동작으로 돌아간다.
 * 호출 시점에 읽으므로 같은 프로세스의 시험에서 두 동작을 모두 확인할 수 있다.
 */
/**
 * 요청을 보낸 프레임의 출처. 아직 주소가 없는 iframe(빈 주소)이나 해석할 수 없는 주소는 null로 돌려 '허용 출처 아님'으로 다룬다.
 * 예외를 던지면 요청 검사 전체가 ERR_INVALID_URL로 끝난다(2026-11-14 그리팅 공고 '지원하기').
 */
const genericFrameOrigin=frame=>{try{return new URL(frame.url()).origin;}catch{return null;}};
export const genericSubmitOnlyGuard=()=>process.env.JOBIS_REQUEST_GUARD!=='strict';

/**
 * 기존 로그인 컨텍스트의 실행 구간에 설치할 네트워크 경계.
 * authorize는 중앙 승인과 자료 해시를 확인하는 신뢰된 호출자이며 모델 응답이 아니다.
 * 쓰기는 준비된 해시 또는 PC가 실제 본문을 검증한 뒤 중앙에서 받은 단발 허가만 통과한다.
 */
export async function createGenericActionPolicy({ context, page, allowedOrigin, readOrigins = [],
  authorize, authorizeRequest, verifyRequest, protocolOwnsRequest, dispatchAuthorized, dispatchSessionMaintenance, allowProtocolRead, allowRecoveryRead, entryAuthenticationRequired, assertCurrent, assertPublicUrl, allowEntryNavigation=()=>false, allowLoopbackForTest = false }) {
  // 이동 중인 화면의 인증 확인이 끝나지 않으면 작업 전체가 멈춘다(2026-11-13 토스 지원하기, 10분 넘게 멈춤).
  // 10초 안에 확인하지 못하면 인증 화면이 아닌 것으로 보고, 이후의 요청 차단·검증은 그대로 판정한다.
  // target: 확인할 창. 기본은 작업 창이고, 입력 전 진입으로 연 새 창이면 그 창을 본다.
  const entryAuthenticationCheck=(target)=>genericWithin(entryAuthenticationRequired?.(target),10000,false);
  const submitOnly=genericSubmitOnlyGuard();
  genericRequire(typeof authorize === 'function' && typeof assertCurrent === 'function', 'PC_GENERIC_AUTHORIZATION_REQUIRED');
  genericRequire(allowLoopbackForTest || typeof assertPublicUrl==='function','PC_GENERIC_EGRESS_GUARD_REQUIRED');
  genericRequire(genericOrigin(allowedOrigin, allowLoopbackForTest) === allowedOrigin, 'PC_GENERIC_ORIGIN_INVALID');
  const readable = new Set([allowedOrigin, ...readOrigins.map(url => genericOrigin(url, allowLoopbackForTest))]);
  const networkProgress=await genericNetworkProgress(context,page,allowedOrigin);
  let active = null, closed = false;
  const blocked = [];
  if(process.env.JOBIS_STEP_AUTOMATION==='1')globalThis.__jobisBlocked=blocked;
  const entry=createGenericEntryNavigation({context,page,canOpen:allowEntryNavigation,assertCurrent,
    adoptPopup:async opened=>{await contextRedirectGuard(context)?.waitForPage(opened);await redirectGuard.ensureFrame(opened.mainFrame());},
    validateDestination:async value=>{
      const url=new URL(value);genericOrigin(value,allowLoopbackForTest);
      genericRequire(url.origin===allowedOrigin&&!genericIrreversibleUrl(url),'PC_GENERIC_ENTRY_DESTINATION_BLOCKED');
      if(!allowLoopbackForTest)await assertPublicUrl(value);
    }});
  await contextRedirectGuard(context)?.resume(page);
  const redirectGuard=await createGenericRedirectGuard({context,page,
    onBlocked:code=>{blocked.push(code);active?.blocked.push(code);},
    validateDestination:async value=>{
      const url=new URL(value);
      genericOrigin(value,allowLoopbackForTest);
      // 이동 응답으로 새로운 origin 권한을 얻을 수 없다. 직접 허용한 CDN 자산 읽기는 기존 route가 처리한다.
      genericRequire(url.origin===allowedOrigin&&!genericIrreversibleUrl(url),'PC_GENERIC_REDIRECT_DESTINATION_BLOCKED');
      if(allowLoopbackForTest)genericRequire(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'PC_GENERIC_TEST_LOCAL_ONLY');
      else await assertPublicUrl(value);
      await assertCurrent();
      genericRequire(!closed,'PC_GENERIC_REDIRECT_GUARD_CLOSED');
    }});
  const owners = new WeakMap(), startedAt = new WeakMap();
  const requestStarted = request => {
    if(active && ['document','xhr','fetch'].includes(request.resourceType())) {
      owners.set(request,active);startedAt.set(request,Date.now());active.pending.add(request);active.lastActivity=Date.now();
    }
  };
  const requestFinished = async request => { const state=owners.get(request);if(state){
    try{const response=await request.response(),write=state.sent.get(request);if(write){write.responseReceived=!!response;write.httpStatus=response?.status()??0;}}catch{}
    finally{state.pending.delete(request);state.lastActivity=Date.now();}
  }};
  context.on('request',requestStarted);context.on('requestfinished',requestFinished);context.on('requestfailed',requestFinished);
  const route = async route => {
    if(closed)return route.abort();
    const entered=await entry.route(route);
    if(entered===true)return;
    const request = route.request();
    let url;
    // 'popup-document'는 진입 처리가 목적지를 확인한, 아직 창이 없는 새 창 첫 문서다. 창이 생기면 adoptPopup이 검사를 붙인다.
    try { if(entered!=='popup-document')await redirectGuard.ensureFrame(request.frame());
      url = new URL(request.url()); genericOrigin(url.href, allowLoopbackForTest);
      if(allowLoopbackForTest) genericRequire(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'PC_GENERIC_TEST_LOCAL_ONLY');
      else await assertPublicUrl(url.href);
    }
    catch(error) {
      // 시험 전용 진단: 단계 모드에서만 차단 이유를 남긴다.
      if(process.env.JOBIS_STEP_AUTOMATION==='1')(globalThis.__jobisRouteErrors??=[]).push(String(error?.code??error?.message).slice(0,200));
      blocked.push('INVALID_ORIGIN'); return route.abort(); }
    const method = request.method();
    const irreversible = genericIrreversibleUrl(url);
    const read = ['GET','HEAD','OPTIONS'].includes(method);
    // 제출만 막기(기본): 화면 이동 요청은 이 예외에 넣지 않는다(출처·제출 주소 검사를 그대로 거친다).
    // "누르기"가 일으킨 쓰기는 저장·제출일 수 있으므로 아래의 건별 허가를 그대로 거친다.
    // 사이트 규약이 직접 확인·기록하는 쓰기(윈스 첨부 업로드·임시저장)는 예외로 통과시키지 않는다. 통과시키면 업로드가 기록되지 않아
    // PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED로 멈춘다(2026-11-13 윈스 증명사진).
    if(submitOnly&&!irreversible&&!request.isNavigationRequest()&&(read||!active||active.plan?.operation!=='click')&&
        (read||!protocolOwnsRequest?.(request))){
      if(!read&&active)active.relaxedWrites=(active.relaxedWrites??0)+1;
      return route.continue();
    }
    if(!irreversible&&blockedGenericTelemetry(request,allowedOrigin)){
      blocked.push('TELEMETRY_BLOCKED');if(active)active.telemetryBlocked++;return route.abort();
    }
    if(!irreversible&&blockedGenericPrefetch(request,allowedOrigin)){
      blocked.push('PREFETCH_BLOCKED');return route.abort();
    }
    if(read&&request.isNavigationRequest()&&active?.evidence?.nativeForm){
      const prior=request.redirectedFrom();
      const savedRedirect=method==='GET'&&url.origin===allowedOrigin&&request.frame()===active.evidence.nativeForm.frame&&
        prior?.method()==='POST'&&active.sent.has(prior)&&(await prior.response())?.status()===303;
      if(!savedRedirect){active.blocked.push('PC_GENERIC_NATIVE_FORM_REQUEST_CHANGED');return route.abort();}
    }
    if (!irreversible && read && readable.has(url.origin) && (!request.isNavigationRequest() || url.origin === allowedOrigin))
      return entered==='popup-document'&&contextRedirectGuard(context)?
        contextRedirectGuard(context).continueRequest(route).catch(()=>route.abort().catch(()=>{})):route.continue();
    if(!irreversible&&['GET','OPTIONS'].includes(method)&&!request.redirectedFrom()&&!request.isNavigationRequest()&&request.frame()===page.mainFrame()&&
      await allowProtocolRead?.(request))return route.continue();
    // 중앙이 수락한 복구 항목의 사전 조회만 별도 허용한다. 복구는 일반 입력 lease를 발급하지 않는다.
    if(!irreversible&&method==='POST'&&!active&&!request.redirectedFrom()&&!request.isNavigationRequest()&&
      request.frame()===page.mainFrame()&&await allowRecoveryRead?.(request)){
      try{await assertCurrent();genericRequire(!active&&!closed&&await allowRecoveryRead(request),'PC_GENERIC_READ_APPROVAL_CHANGED');}
      catch{blocked.push('PC_GENERIC_READ_APPROVAL_CHANGED');return route.abort();}
      return route.continue();
    }
    // 일부 검색 API는 읽기에도 POST를 쓴다. 실행 중인 승인 자료와 어댑터가 대조한 조회만 통과시킨다.
    if(!irreversible&&method==='POST'&&active&&['fill','select'].includes(active.plan.operation)&&
      active.plan.materialRef&&Date.now()<active.expiresAt&&!request.redirectedFrom()&&!request.isNavigationRequest()&&
      request.frame()===page.mainFrame()&&await allowProtocolRead?.(request)){
      const current=active;
      try{await assertCurrent();genericRequire(active===current&&!closed&&Date.now()<current.expiresAt,'PC_GENERIC_READ_APPROVAL_CHANGED');}
      catch{current.blocked.push('PC_GENERIC_READ_APPROVAL_CHANGED');return route.abort();}
      return route.continue();
    }
    // 승인한 페이지의 공개 자산은 CDN에서도 읽는다. 외부 API·문서 이동·쓰기를 이 예외로 허용하지 않는다.
    if (!irreversible && approvedPageAsset(request,allowedOrigin)) return route.continue();
    if(!irreversible&&!read&&dispatchSessionMaintenance){
      try{if(await dispatchSessionMaintenance({route,request}))return;}
      catch(error){const reason=/^PC_[A-Z_]+$/.test(error.message)?error.message:'PC_LOGIN_EXPIRED';blocked.push(reason);active?.blocked.push(reason);return route.abort();}
    }
    if (!irreversible && allowEntryNavigation() && await publicEntryRead(request,allowedOrigin)) return route.continue();
    // 도착한 인증 화면의 초기화 요청은 보내지 않는다. 확인된 문서 GET 진입만
    // 영수증에 남기고, 요청 허용은 기존의 별도 로그인 창으로 넘긴다.
    if (!irreversible && !read && active?.entryOnly && allowEntryNavigation() &&
        !request.isNavigationRequest() && url.origin===allowedOrigin) {
      const entryState=active;
      let owner=null;try{owner=request.frame().page();}catch{}
      // 이 작업 창이 입력 전 진입으로 연 새 창의 로그인 화면도 같은 규칙을 따른다(윈스 "지원하기 (새 창)").
      const entryWindow=owner===page||!!owner&&await owner.opener().catch(()=>null)===page;
      if(entryWindow && await entryAuthenticationCheck(owner) && active===entryState &&
          !closed && allowEntryNavigation()) {
        blocked.push('ENTRY_AUTH_REQUEST_BLOCKED');entryState.entryAuthBlocked++;
        return route.abort();
      }
    }
    // 입력 전 새 창 진입 동안의 외부 부수 요청은 계속 차단한다. 검증된 문서 GET
    // 이동이 실제로 끝났을 때만 이 차단을 지원서 진입 실패와 분리한다.
    if(!irreversible&&active?.entryOnly&&allowEntryNavigation()&&!request.isNavigationRequest()&&url.origin!==allowedOrigin){
      let sourceApproved=false;try{sourceApproved=request.frame().page()===page;}catch{}
      if(sourceApproved){blocked.push('ENTRY_EXTERNAL_REQUEST_BLOCKED');active.entryExternalBlocked++;
        return route.abort();}
    }
    const payload = request.postDataBuffer() ?? Buffer.alloc(0);
    let outboundPayload=payload;
    const current=active;
    const requestKey=genericDigest([method,url.href,genericHash(payload)]);
    let grant = current?.grants.find(g => g.method === method && g.url === url.href && g.remaining > 0 &&
      payload.length <= g.maxBytes && genericHash(payload) === g.bodySha256);
    if(!irreversible && !read && !grant && current && current.plan.alreadyMatched!==true && !current.used.has(requestKey) &&
      Date.now()<current.expiresAt && current.evidence && typeof verifyRequest==='function'&&typeof authorizeRequest==='function'){
      try{
        genericRequire(current.leaseId&&!current.authorizing.has(requestKey)&&current.requestCount<8,'PC_GENERIC_REQUEST_DUPLICATE');
        current.authorizing.add(requestKey);current.requestCount++;
        await assertCurrent();
        const verified=await verifyRequest({request,plan:current.plan,evidence:current.evidence});
        if(verified.replacementBody!==undefined){
          const fairy=verified.proof?.protocol?.adapter==='fairy-step.v1'&&verified.replacementBody.length<2_000_000&&
            verified.proof.protocol.stage==='draft_save'&&verified.proof.protocol.recovery?.version==='fairy-prepared-draft-recovery.v1'&&
            current.evidence.fairyDraft===true;
          const mrsPhoto=verified.proof?.protocol?.adapter==='mrs-step.v1'&&verified.proof.protocol.stage==='upload_file'&&
            current.plan.operation==='upload'&&current.evidence.mrsPhotoOriginal===true&&verified.proof.sourceSha256===current.plan.sourceSha256&&
            verified.replacementBody.length<=10487808&&/^multipart\/form-data;\s*boundary=[A-Za-z0-9-]{1,100}$/.test(verified.replacementContentType??'');
          genericRequire(Buffer.isBuffer(verified.replacementBody)&&verified.originalBodySha256===genericHash(payload)&&
            (fairy||mrsPhoto)&&typeof dispatchAuthorized==='function','PC_GENERIC_RECOVERY_REQUEST_CHANGED');
          outboundPayload=verified.replacementBody;
        }
        genericRequire(verified.request.method===method&&verified.request.url===url.href&&
          verified.request.bodySha256===genericHash(outboundPayload)&&verified.request.sizeBytes===outboundPayload.length,'PC_GENERIC_REQUEST_CHANGED');
        // 결합 원문은 PC 안에만 남긴다. 중앙은 실제 전송할 본문의 해시와 복구 증거만 승인한다.
        const permit=await authorizeRequest({leaseId:current.leaseId,plan:current.plan,request:verified.request,proof:verified.proof});
        genericRequire(active===current&&!closed&&permit?.leaseId===current.leaseId&&permit.method===method&&permit.url===url.href&&
          permit.bodySha256===genericHash(outboundPayload)&&permit.proofSha256===verified.proof.proofSha256&&permit.count===1&&
          Number.isSafeInteger(permit.maxBytes)&&permit.maxBytes>=outboundPayload.length&&permit.maxBytes<=82*1024*1024&&
          Date.parse(permit.expiresAt)>Date.now()&&Date.parse(permit.expiresAt)<=current.expiresAt,'PC_GENERIC_REQUEST_NOT_AUTHORIZED');
        grant={...permit,remaining:1,verified};current.grants.push(grant);
      }catch(error){current.blocked.push(/^PC_[A-Z_]+$/.test(error.message)?error.message:'REQUEST_VALIDATION_FAILED');debugBlocked(error.message,request,payload);return route.abort();}
      finally{current.authorizing.delete(requestKey);}
    }
    if (!irreversible && !read && grant && current && Date.now() < current.expiresAt&&!current.used.has(requestKey)) {
      try { await assertCurrent(); }
      catch { current.blocked.push('OWNER_OR_APPROVAL_CHANGED'); return route.abort(); }
      if(active!==current || Date.now()>=current.expiresAt || closed || grant.remaining<1) {
        current.blocked.push('GRANT_CHANGED_OR_ALREADY_USED');return route.abort();
      }
      grant.remaining--;
      current.used.add(requestKey);
      const written={method,urlSha256:genericHash(url.href),bodySha256:grant.bodySha256,responseReceived:false,httpStatus:0};
      current.writes.push(written);current.sent.set(request,written);
      if(dispatchAuthorized&&grant.verified){
        try{if(await dispatchAuthorized({route,request,plan:current.plan,leaseId:current.leaseId,verified:grant.verified}))return;
          genericRequire(!grant.verified.replacementBody,'PC_GENERIC_RECOVERY_DISPATCH_REQUIRED');}
        catch(error){current.blocked.push(/^PC_[A-Z_]+$/.test(error.message)?error.message:'PROTOCOL_RESPONSE_UNCONFIRMED');return route.abort();}
      }
      return route.continue();
    }
    const reason = irreversible ? 'FINAL_COMMIT_BLOCKED' : 'REQUEST_NOT_GRANTED';
    blocked.push(reason);
    debugBlocked(reason,request,payload);
    active?.blocked.push(reason);
    // 인증·본문·쿼리를 남기지 않고 다음 복구에서 차단 종류를 구별한다.
    if(active&&active.blockedResources.length<12)active.blockedResources.push({reason,method,
      origin:url.origin,pathSha256:genericHash(url.pathname),resourceType:request.resourceType(),
      ...(url.pathname.endsWith('.wasm')?{assetKind:'wasm'}:{})});
    return route.abort();
  };
  await context.route('**/*', route);
  await context.routeWebSocket('**/*', socket => socket.close());
  let handedPopup = null;
  const popup = opened => { if (opened !== page && !genericEntryNavigationPending(context)) opened.close().catch(() => {}); };
  context.on('page', popup);
  const download = item => item.cancel().catch(() => {});
  page.on('download', download);
  return {
    blocked,
    /** 직전 클릭에서 열려 작업 창으로 넘길 새 창. 한 번만 꺼낸다. */
    takePopup() { const opened = handedPopup; handedPopup = null; return opened; },
    async checkAction(plan) {
      genericRequire(!closed && active === null, 'PC_GENERIC_LEASE_BUSY');
      await assertCurrent();
      const authorization = await authorize(plan);
      const expected = genericPlanDigest(plan), expiry = Date.parse(authorization?.expiresAt);
      genericRequire(authorization?.requestSha256 === expected && Number.isFinite(expiry) &&
        expiry > Date.now() && expiry <= Date.now()+150_000 && Array.isArray(authorization.requests) &&
        authorization.requests.length <= 8, 'PC_GENERIC_ACTION_NOT_AUTHORIZED');
      const grants = authorization.requests.map(item => {
        const url = new URL(item.url);
        genericOrigin(url.href, allowLoopbackForTest);
        genericRequire(url.origin===allowedOrigin&&['POST','PUT','PATCH'].includes(item.method) &&
          /^[a-f0-9]{64}$/.test(item.bodySha256) && Number.isSafeInteger(item.maxBytes) && item.maxBytes >= 0 &&
          item.maxBytes <= 82*1024*1024 && item.count === 1, 'PC_GENERIC_REQUEST_GRANT_INVALID');
        return {...item, url: url.href, remaining: 1};
      });
      genericRequire(plan.alreadyMatched!==true||grants.length===0,'PC_GENERIC_ALREADY_MATCHED_WRITE_FORBIDDEN');
      let consumed = false, ended = false;
      const state = {expiresAt: expiry, grants, blocked: [], blockedResources:[], writes: [],pending:new Set(),lastActivity:Date.now(),
        leaseId:authorization.leaseId,plan,evidence:null,authorizing:new Set(),used:new Set(),sent:new WeakMap(),requestCount:0,
        entryOnly:false,entryExternalBlocked:0,entryAuthBlocked:0,telemetryBlocked:0};
      const lease = {
        requestSha256: expected,
        bindEvidence(evidence){genericRequire(!consumed&&!ended&&!state.evidence,'PC_GENERIC_EVIDENCE_ALREADY_BOUND');state.evidence=evidence;},
        async consume() {
          genericRequire(!closed && !consumed && !ended && active === null && Date.now() < expiry, 'PC_GENERIC_LEASE_ALREADY_USED');
          await assertCurrent(); consumed = true; active = state;
          state.entryOnly=plan.operation==='click'&&allowEntryNavigation();entry.start(plan);
        },
        async verify() {
          const navigation=await entry.finish();
          if(navigation?.popup){handedPopup=navigation.popup;}
          // 쓰기 허가를 하나도 받지 않은 동작(저장된 단계의 읽기 이동 등)은 허가 시간이 지나도 화면이 안정될 때까지 기다린다.
          // 실제 단계 문서가 20초 넘게 걸려 60초 허가를 0.4초 남기거나 넘긴 적이 있다(EXP-0173). 만료 뒤의 쓰기 요청은 계속 차단·기록된다.
          const withoutWrite=()=>state.grants.length===0&&state.writes.length===0;
          // 실제 단계 문서는 45초 뒤에도 늦은 인증 조회가 진행 중인 적이 있어(2026-11-12 n70) 쓰기 없는 동작은 75초까지 기다린다.
          const deadline=withoutWrite()?Date.now()+75000:Math.min(expiry,Date.now()+45000);
          // 파일 bytes 대조가 오래 걸렸어도, 동작 직후 아직 도착하지 않은 요청을 기다린다.
          state.lastActivity=Date.now();
          let browserPending=await networkProgress.pending();
          // 정책이 읽기·조회로 통과시킨 요청(전송 기록 없음)은 페이지가 응답을 받거나 버린 뒤에도 완료 신호가 오지 않을 때가 있다.
          // 페이지 쪽 진행 중 요청이 0이고 8초 넘게 남아 있는 조회는 쓰기 확인을 막지 않는다. 쓰기·이동 요청은 끝까지 기다리고 그대로 막는다.
          const staleReads=()=>browserPending?0:[...state.pending].filter(request=>!state.sent.has(request)&&!request.isNavigationRequest()&&
            ['xhr','fetch'].includes(request.resourceType())&&Date.now()-(startedAt.get(request)??Date.now())>8000).length;
          while(Date.now()<deadline && (browserPending||state.pending.size-staleReads()||Date.now()-state.lastActivity<120)){
            await wait(30);browserPending=await networkProgress.pending();
          }
          // 기다림이 끝난 뒤(아래 확인을 하는 사이)에 페이지가 새로 시작한 조회는 이 동작의 결과가 아니다. 끝난 시점까지 시작된 요청만 센다
          // (2026-11-14 윈스 전공 검색: 기다림이 끝난 직후 시작된 조회 하나 때문에 입력이 실패로 처리됨).
          const settledAt=Date.now();
          await assertCurrent();
          const authenticationHandoff=!!navigation && state.entryOnly && allowEntryNavigation() &&
            await entryAuthenticationCheck(navigation.popup??page);
          const lateReads=[...state.pending].filter(request=>!state.sent.has(request)&&!request.isNavigationRequest()&&
            ['xhr','fetch'].includes(request.resourceType())&&(startedAt.get(request)??0)>settledAt).length;
          const unfinishedRequests=Math.max(0,state.pending.size-staleReads()-lateReads);
          if(ended || Date.now()>=expiry&&!withoutWrite() || browserPending || unfinishedRequests || state.blocked.length ||
            // 제출만 막기(기본)에서는 진입 클릭 중 페이지가 다른 출처로 보낸 부수 쓰기(통계 등)를 막기만 하고 클릭 실패로 세지 않는다.
            // 같은 창에서 지원서로 넘어가는 사이트는 새 창 이동이 없어, 이런 요청 하나로 진입이 간헐적으로 실패했다(2026-11-14 토스 '지원하기').
            state.entryExternalBlocked&&!navigation&&!submitOnly || state.entryAuthBlocked&&!authenticationHandoff)throw Object.assign(new AgentError('PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED'),{
              networkFailure:{ended,expired:Date.now()>=expiry,browserPending,pendingRequests:unfinishedRequests,
                blockedReasons:[...state.blocked],entryConfirmed:!!navigation,blockedExternalRequests:state.entryExternalBlocked,
                blockedAuthenticationRequests:state.entryAuthBlocked,
                ...(state.blockedResources.length?{blockedResources:state.blockedResources}:{})}});
          return {writeRequests: state.writes.length, requestHashes: state.writes,
            ...(state.telemetryBlocked?{blockedTelemetryRequests:state.telemetryBlocked}:{}),
            ...(navigation?{entryNavigation:{sourceSha256:genericHash(navigation.source),destinationSha256:genericHash(navigation.destination),initialRequestBlocked:navigation.initialRequestBlocked,popupOpened:!!navigation.popup,
              blockedExternalRequests:state.entryExternalBlocked,
              ...(state.entryAuthBlocked?{blockedAuthenticationRequests:state.entryAuthBlocked}:{})}}:{})};
        },
        async close() { ended = true; if (active === state) active = null;await entry.cancel();state.evidence=null; },
      };
      leases.add(lease);
      return lease;
    },
    async close() {
      closed = true; active = null;
      await entry.close();
      redirectGuard.close();
      context.off('page', popup); page.off('download', download);
      context.off('request',requestStarted);context.off('requestfinished',requestFinished);context.off('requestfailed',requestFinished);
      // 닫힌 정책을 읽기/쓰기 모두 거부하는 상태로 유지한다. 컨텍스트는 호출자가 닫는다.
    },
    /** 닫은 뒤 이동 검사 세션도 해제한다. 호출자가 더 나중에 설치한 route가 요청을 맡을 때만 쓴다. */
    async release() { await this.close(); await redirectGuard.release(); },
  };
}
