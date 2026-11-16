import { AgentError } from './agent-client.mjs';

const redirects = new Set([301,302,303,307,308]);
const reads = new Set(['GET','HEAD']);
const installed=new WeakMap();
// 멈춰 둔 요청이 그사이 사라졌을 때 Chromium이 돌려주는 오류. 화면 이동으로 이전 문서의 요청이 취소되면 생긴다(2026-11-13 토스 지원하기).
const requestGone=error=>/Invalid InterceptionId|Invalid state for continueInterceptedRequest|Target closed|Session closed|has been closed/i.test(String(error?.message??''));
// 다른 창의 guard가 새 창에 붙인 세션. 그 새 창이 작업 창이 되어 자기 guard를 만들면 해제한다.
// 닫힌 guard의 세션이 남으면 새 창의 모든 요청을 PC_GENERIC_REDIRECT_GUARD_CLOSED로 막는다(윈스 지원서 작성 창 500).
const adopted=new WeakMap();

/**
 * Playwright route는 redirect의 첫 요청만 처리한다. Chromium의 별도 Fetch 세션은
 * 각 응답과 후속 요청을 전송 전에 멈추며, 원래 요청의 쓰기 승인을 대신하지 않는다.
 * URL/본문/인증 헤더를 보관하거나 다시 전송하지 않는다.
 */
export async function createGenericRedirectGuard({context,page,validateDestination,onBlocked}) {
  const previous=installed.get(page);
  if(previous&&!previous.isClosed())throw new AgentError('PC_GENERIC_REDIRECT_GUARD_BUSY');
  const frames=new WeakMap(),sessions=new Set();let closed=false,failed=false,retired=false;
  const blocked=code=>onBlocked(code);
  const fatal=()=>{failed=true;blocked('PC_GENERIC_REDIRECT_GUARD_FAILED');void page.close().catch(()=>{});};
  const attach=async target=>{
    const session=await context.newCDPSession(target);sessions.add(session);
    session.on('Fetch.requestPaused',event=>{void (async()=>{
      if(retired)return;
      const response=event.responseStatusCode!==undefined||event.responseErrorReason!==undefined;
      try{
        if(closed||failed)throw new AgentError('PC_GENERIC_REDIRECT_GUARD_CLOSED');
        if(response&&redirects.has(event.responseStatusCode)){
          const locations=(event.responseHeaders??[]).filter(header=>header.name.toLowerCase()==='location');
          if(locations.length!==1||!locations[0].value)throw new AgentError('PC_GENERIC_REDIRECT_LOCATION_INVALID');
          const method=event.request.method;
          // 307/308은 본문을 그대로 재전송한다. 301/302도 POST 외 쓰기는 GET으로 바꾸지 않는다.
          if(!reads.has(method)&&!(method==='POST'&&[301,302,303].includes(event.responseStatusCode)))
            throw new AgentError('PC_GENERIC_REDIRECT_WRITE_BLOCKED');
          await validateDestination(new URL(locations[0].value,event.request.url).href);
        }else if(!response&&event.redirectedRequestId){
          if(!reads.has(event.request.method))throw new AgentError('PC_GENERIC_REDIRECT_WRITE_BLOCKED');
          await validateDestination(event.request.url);
        }
        if(closed||failed)throw new AgentError('PC_GENERIC_REDIRECT_GUARD_CLOSED');
        await session.send(response?'Fetch.continueResponse':'Fetch.continueRequest',{requestId:event.requestId});
      }catch(error){
        // 이어 보내려는 순간 요청이 이미 사라졌다면 막은 것이 아니다. 보낸 것도 없으므로 창을 닫지 않고 그대로 둔다.
        if(requestGone(error))return;
        blocked(/^PC_[A-Z_]+$/.test(error?.code??error?.message)?(error.code??error.message):'PC_GENERIC_REDIRECT_BLOCKED');
        try{await session.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});}
        catch(failure){if(!requestGone(failure)&&!retired&&!page.isClosed())fatal();} // 이미 사라진 요청은 실패시킬 대상이 없다
      }
    })();});
    await session.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'},{urlPattern:'*',requestStage:'Response'}]});
    return session;
  };
  const main=page.mainFrame();
  frames.set(main,attach(page));
  try{await frames.get(main);}catch{fatal();throw new AgentError('PC_GENERIC_REDIRECT_GUARD_REQUIRED');}
  async function ensureFrame(frame){
    if(closed||failed)throw new AgentError('PC_GENERIC_REDIRECT_GUARD_CLOSED');
    if(!frames.has(frame))frames.set(frame,(async()=>{
      const parent=frame.parentFrame();
      if(!parent){
        // 이 작업 창이 window.open으로 연 새 창의 문서도 같은 이동 검사를 받는다(윈스 "지원하기 (새 창)").
        // 새 창을 작업 창으로 넘기기 전 첫 이동 구간이다. 이 창이 열지 않은 창은 지금처럼 받지 않는다.
        let owner=null;try{owner=frame.page();}catch{}
        if(!owner||owner===page||await owner.opener().catch(()=>null)!==page)throw new AgentError('PC_GENERIC_REDIRECT_FRAME_UNSUPPORTED');
        try{
          const session=await attach(owner);
          adopted.set(owner,{async retire(){sessions.delete(session);await session.send('Fetch.disable').catch(()=>{});await session.detach().catch(()=>{});}});
          return session;
        }catch{throw new AgentError('PC_GENERIC_REDIRECT_FRAME_UNSUPPORTED');}
      }
      await ensureFrame(parent);
      // 박힌 영상·지도 틀은 처음에 빈 문서로 붙었다가 다른 프로세스로 옮겨 가며 대상이 바뀐다. 그 순간 붙이면 실패하므로
      // 잠깐 뒤 다시 붙인다(2026-11-15 그리팅 긴트: 공고 화면의 유튜브·구글 틀 때문에 진입 단계에서 멈춤).
      // 그 사이 사라진 틀은 요청을 보낼 수 없으므로 지킬 대상이 아니다. 끝까지 붙지 않는 살아 있는 틀은 지금처럼 막는다.
      for(let attempt=0;;attempt++){
        if(frame.isDetached())return null;
        try{return await attach(frame);}catch(error){
          // 같은 프로세스의 iframe은 이미 부모 CDP 세션에 포함된다. 다른 오류는 무시하지 않는다.
          if(frame.isDetached())return null;
          if(/does not have a separate CDP session.*part of the parent frame's session/.test(error.message))return null;
          if(attempt>=3)throw new AgentError('PC_GENERIC_REDIRECT_FRAME_UNSUPPORTED');
          await new Promise(resolve=>setTimeout(resolve,400));
        }
      }
    })());
    return frames.get(frame);
  }
  try{for(const frame of page.frames())await ensureFrame(frame);}catch{closed=true;throw new AgentError('PC_GENERIC_REDIRECT_FRAME_UNSUPPORTED');}
  const lifecycle={isClosed:()=>closed,async retire(){
    // 새 guard가 먼저 설치된 뒤에만 이전 세션을 해제한다. 보류 중의 무방비 구간은 만들지 않는다.
    retired=true;
    for(const session of sessions){await session.send('Fetch.disable').catch(()=>{});await session.detach().catch(()=>{});}
  }};
  installed.set(page,lifecycle);await previous?.retire();
  const foreign=adopted.get(page);if(foreign){adopted.delete(page);await foreign.retire();}
  return {
    ensureFrame,
    close(){closed=true;},
    /** 사람이 직접 로그인하는 구간처럼 이 guard가 더는 요청을 맡지 않을 때. 닫고 세션도 모두 해제한다. */
    async release(){closed=true;await lifecycle.retire();},
  };
}
