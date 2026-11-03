import {mrsTarget,MRS_ORIGIN} from './mrs-transfer.mjs';

/** 조회 토큰만 살아 있을 수 있다. 입력 전에 저장용 세션도 확인하며 양식에는 쓰지 않는다. */
export async function refreshMrsWriteSession(page){
 const target=mrsTarget(page.url()),url=MRS_ORIGIN+'/app/applicant/v2/keepLogin';
 let consumed=false,observedStatus;
 const handler=async route=>{
  const r=route.request();if(r.url()!==url)return route.fallback();
  if(consumed||r.method()!=='POST'||r.postData()||r.redirectedFrom()||r.isNavigationRequest()||r.frame()!==page.mainFrame()||page.url()!==target.pageUrl)return route.abort();
  consumed=true;
  const response=await route.fetch({maxRedirects:0,timeout:15000});
  observedStatus=response.status();
  return route.fulfill({response});
 };
 await page.context().route('**/*',handler);
 try{
  const status=await page.evaluate(async url=>{const r=await fetch(url,{method:'POST',credentials:'include',redirect:'error',signal:AbortSignal.timeout(15000)});return r.status;},url);
  if(!consumed||status!==observedStatus)throw Error('PC_SESSION_REFRESH_UNAVAILABLE');
  if(status===200)return {authenticationRequired:false};
  if(status===401||status===403)return {authenticationRequired:true,loginUrl:MRS_ORIGIN+'/v1/applicant/modify-resume/login?jobnoticeSn='+target.notice};
  throw Error('PC_SESSION_REFRESH_UNAVAILABLE');
 }catch(error){
  if(error.message==='PC_SESSION_REFRESH_UNAVAILABLE')throw error;
  throw Error('PC_SESSION_REFRESH_UNAVAILABLE');
 }finally{await page.context().unroute('**/*',handler);}
}
