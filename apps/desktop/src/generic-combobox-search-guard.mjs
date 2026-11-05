import { genericRequire } from './generic-action-policy.mjs';

/** 검색 목록을 여는 Enter는 입력 제출 권한이 아니다. 이 구간은 조회 요청만 통과시킨다. */
export async function createComboboxSearchGuard(target){
  const page=target.frame.page();let blocked=false,closed=false,listener;
  const route=async route=>{
    const request=route.request();
    if(request.isNavigationRequest()||!['GET','HEAD'].includes(request.method())){
      blocked=true;
      // document 요청의 abort는 오류 페이지로 바뀌어 미저장 입력을 잃을 수 있다.
      // 전송 없이 204로 끝내 원래 문서는 유지하고, 호출자에게 별도 차단 오류를 반환한다.
      if(request.isNavigationRequest())await route.fulfill({status:204,body:''});
      else await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  };
  await page.route('**/*',route);
  try{listener=await target.handle.evaluateHandle(control=>{
    const state={attempted:false},view=control.ownerDocument.defaultView;
    const stop=event=>{state.attempted=true;event.preventDefault();event.stopImmediatePropagation();};
    view.addEventListener('submit',stop,true);
    return {state,close:()=>view.removeEventListener('submit',stop,true)};
  });}catch(error){await page.unroute('**/*',route);throw error;}
  return {
    async assertReadOnly(){
      genericRequire(!blocked&&!await listener.evaluate(value=>value.state.attempted),'PC_GENERIC_SEARCH_SUBMISSION_BLOCKED');
    },
    async close(){if(closed)return;closed=true;
      await listener.evaluate(value=>value.close()).catch(()=>{});await listener.dispose().catch(()=>{});
      await page.unroute('**/*',route);
    }
  };
}
