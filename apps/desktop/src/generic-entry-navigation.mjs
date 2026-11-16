import { setTimeout as wait } from 'node:timers/promises';

const armed = new WeakMap();
const fail = code => { throw Error(code); };
// 사람이 로그인하는 동안 작업 창에서 직접 연 새 탭(예: 윈스 "지원서 수정")은 닫지 않는다(2026-11-13 단계 시험).
const humanWindows = new WeakSet();
export const genericEntryNavigationPending = context => armed.has(context)||humanWindows.has(context);
/** 로그인 대기 구간에만 켠다. 끈 뒤에 열린 새 탭은 지금처럼 닫는다. */
export function allowGenericHumanWindows(context,allowed){ if(allowed)humanWindows.add(context); else humanWindows.delete(context); }

/**
 * 입력 전 공고의 "새 창" 클릭을 처리한다. 새 창을 열린 그대로 두고 작업 창으로 넘긴다(2026-11-13 사용자 결정).
 * 새 창과 원래 창이 서로 메시지를 주고받는 사이트가 많아 새 창을 닫고 같은 주소를 다시 여는 방식은 쓰지 않는다.
 * 새 창의 요청은 기존 작업 정책을 그대로 거친다. 실행 중인 클릭에서 열린, 이 창이 연 새 창 하나만 받는다.
 */
export function createGenericEntryNavigation({context,page,canOpen,assertCurrent,validateDestination,adoptPopup}) {
  let active = null, closed = false;
  const popup = opened => {
    const row = active;
    if (!row || !armed.has(context) || opened === page) return;
    row.windows.push(opened);
    row.work.push((async()=>{
      if (await opened.opener() !== page) { row.error='PC_GENERIC_ENTRY_OPENER_CHANGED'; await opened.close().catch(()=>{}); return; }
      // 새 창이 생기자마자 이동 검사를 붙인다. 첫 문서 뒤의 리다이렉트도 같은 출처만 받는다.
      try { await adoptPopup?.(opened); }
      catch { row.error='PC_GENERIC_REDIRECT_FRAME_UNSUPPORTED'; await opened.close().catch(()=>{}); }
    })());
  };
  context.on('page',popup);
  const disarm = row => { if(active===row)active=null;if(armed.get(context)===row)armed.delete(context); };
  return {
    start(plan) {
      if(closed||active||plan.operation!=='click'||!canOpen())return;
      const row={source:page.url(),url:null,error:null,windows:[],work:[],requests:0};
      active=row;armed.set(context,row);
    },
    /**
     * true: 여기서 끝냈다(차단). 'popup-document': 아직 창(frame)이 없는 새 창 첫 문서로, 목적지를 확인했다.
     * 호출자는 이 경우에만 frame 확인을 건너뛰고 나머지 판정은 그대로 한다. false: 기존 정책에 맡긴다.
     */
    async route(route) {
      const row=active,request=route.request();
      let owner,frameless=false;
      // window.open의 첫 문서 요청은 창이 만들어지기 전에 나가 frame을 읽을 수 없다(윈스 "지원하기 (새 창)").
      try{owner=request.frame().page();}catch{if(!request.isNavigationRequest())return false;frameless=true;}
      if(owner===page)return false;
      if(!row)return false;
      // 새 창의 첫 문서 요청은 목적지만 확인하고 나머지는 기존 정책에 맡긴다.
      if(request.isNavigationRequest()&&!row.url){
        try{await validateDestination(request.url());row.url=request.url();}
        catch{row.error='PC_GENERIC_ENTRY_DESTINATION_BLOCKED';await route.abort().catch(()=>{});return true;}
        return frameless?'popup-document':false;
      }
      return false;
    },
    async finish() {
      const row=active;if(!row)return null;
      // 입력 전 진입에서 즉시 발생한 window.open만 수집한다.
      await wait(150);await Promise.all(row.work);
      // 문서 요청은 왔는데 새 창 알림이 아직 안 왔으면 조금 더 기다린다. 부하가 큰 PC에서 창 알림이 150ms보다 늦게 온 적이 있다.
      for(let i=0;i<20&&!row.windows.length;i++)await wait(100);
      // 새 창 알림은 첫 문서 응답이 와야 온다. 목적지를 확인한 문서 요청이 있었다면 응답이 늦어도 창을 기다린다.
      // 윈스 "지원하기 (새 창)"은 응답까지 약 10초 걸려, 2초 뒤 받기를 끝내면 늦게 온 창이 닫혔다(2026-11-13).
      for(const until=Date.now()+45000;row.url&&!row.windows.length&&!row.error&&!closed&&Date.now()<until;)await wait(100);
      await Promise.all(row.work);
      disarm(row);
      if(!row.windows.length)return null;
      if(row.error)fail(row.error);
      if(row.windows.length!==1)fail('PC_GENERIC_ENTRY_REQUEST_UNSUPPORTED');
      const opened=row.windows[0];
      await opened.waitForLoadState('domcontentloaded',{timeout:30000}).catch(()=>{});
      if(opened.isClosed())return null;
      await validateDestination(opened.url());await assertCurrent();
      return {source:row.source,destination:opened.url(),initialRequestBlocked:false,popup:opened};
    },
    async cancel() {const row=active;if(!row)return;disarm(row);await Promise.all(row.work);},
    async close() {closed=true;context.off('page',popup);const row=active;if(row){disarm(row);await Promise.all(row.work);}},
  };
}
