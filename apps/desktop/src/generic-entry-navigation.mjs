import { setTimeout as wait } from 'node:timers/promises';

const armed = new WeakMap();
const fail = code => { throw Error(code); };
export const genericEntryNavigationPending = context => armed.has(context);

/** 입력 전 공고의 새 창 GET만 기존 작업 창으로 옮긴다. 팝업 요청은 전송 전에 취소한다. */
export function createGenericEntryNavigation({context,page,canOpen,assertCurrent,validateDestination}) {
  let active = null, closed = false;
  const popup = opened => {
    const row = active;
    if (!row || !armed.has(context) || opened === page) return;
    row.windows.push(opened);
    row.work.push((async()=>{
      if (await opened.opener() !== page) row.error='PC_GENERIC_ENTRY_OPENER_CHANGED';
      await opened.close().catch(()=>{});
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
    async route(route) {
      const row=active,request=route.request();
      let owner;
      try{owner=request.frame().page();}catch{if(!request.isNavigationRequest())return false;}
      if(owner===page)return false;
      if(!row)return false;
      // 첫 팝업 요청은 Page/Frame 생성보다 먼저 올 수 있다. 이 요청을 그대로 보내지 않는다.
      const work=(async()=>{
        try{await route.abort();}catch{row.error='PC_GENERIC_ENTRY_REQUEST_UNSUPPORTED';return;}
        row.requests++;
        if(!request.isNavigationRequest()||request.method()!=='GET'||row.requests!==1){row.error='PC_GENERIC_ENTRY_REQUEST_UNSUPPORTED';return;}
        try{await validateDestination(request.url());row.url=request.url();}
        catch{row.error='PC_GENERIC_ENTRY_DESTINATION_BLOCKED';}
      })();row.work.push(work);await work;return true;
    },
    async finish() {
      const row=active;if(!row)return null;
      // 입력 전 진입에서 즉시 발생한 window.open만 수집한다.
      await wait(150);await Promise.all(row.work);
      // 문서 요청은 왔는데 새 창 알림이 아직 안 왔으면 조금 더 기다린다. 부하가 큰 PC에서 창 알림이 150ms보다 늦게 온 적이 있다.
      for(let i=0;i<20&&row.requests===1&&!row.windows.length;i++)await wait(100);
      disarm(row);
      if(!row.requests&&!row.windows.length)return null;
      if(row.error)fail(row.error);
      if(row.requests!==1||row.windows.length!==1||!row.url)fail('PC_GENERIC_ENTRY_REQUEST_UNSUPPORTED');
      await assertCurrent();await validateDestination(row.url);
      if(closed||page.isClosed()||page.url()!==row.source||!canOpen())fail('PC_GENERIC_ENTRY_PAGE_CHANGED');
      // 위에서 팝업 문서 요청을 취소했으므로 실제 문서 GET은 이것 한 번뿐이다.
      await page.goto(row.url,{waitUntil:'domcontentloaded',timeout:30000});
      await assertCurrent();return {source:row.source,destination:row.url,initialRequestBlocked:true};
    },
    async cancel() {const row=active;if(!row)return;disarm(row);await Promise.all(row.work);},
    async close() {closed=true;context.off('page',popup);const row=active;if(row){disarm(row);await Promise.all(row.work);}},
  };
}
