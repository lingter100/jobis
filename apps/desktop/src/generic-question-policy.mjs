import { AgentError } from './agent-client.mjs';
import { approvedPageAsset, genericOrigin, genericIrreversibleUrl, GENERIC_RISK, GENERIC_DRAFT } from './generic-action-policy.mjs';
import { createGenericRedirectGuard } from './generic-redirect-guard.mjs';
import { mrsReadRequest } from './mrs-read-policy.mjs';

const reads=new Set(['GET','HEAD','OPTIONS']);
const forbidden=/저장|등록|수정|삭제|제거|초기화|추가|첨부|업로드|동의|인증|로그인|로그아웃|결제|취소|\b(?:save|register|update|remove|clear|reset|add|attach|upload|agree|login|logout|sign.?in|sign.?out|cancel)\b/i;
const navigation=/다음|이전|뒤로|계속|열기|보기|문항|자기소개|지원서|지원하기|\b(?:next|previous|back|continue|view|open|questions?|application|apply)\b/i;
const mutationPath=/(?:^|[/_.-])(?:save|register|update|remove|clear|reset|attach|upload|agree|logout|cancel)(?:$|[/_.-])/i;
const mutationQuery=url=>[...url.searchParams].some(([key,value])=>
  /^(?:action|operation|command|method|mode|status)$/i.test(key)&&
  /^(?:save|save_draft|savedraft|register|update|remove|clear|reset|attach|upload|agree|logout|cancel)$/i.test(value));
const fail=code=>{throw new AgentError(code);};

/** 읽기 모드에는 자료 입력·전송을 승인하는 경로 자체가 없다. */
export function assertQuestionNavigation(target,allowedOrigin){
  const m=target.meta;
  if(m.disabled||m.editable||['input','textarea','select','label'].includes(m.tag)||
    ['checkbox','radio','option','combobox','textbox'].includes(m.role)||['submit','reset','file'].includes(m.type)||
    !m.name||GENERIC_RISK.test(m.name)||GENERIC_DRAFT.test(m.name)||forbidden.test(m.name))fail('PC_QUESTION_CLICK_BLOCKED');
  if(m.tag==='a'||m.role==='link'){
    let url;try{url=new URL(m.href,target.frameUrl);}catch{fail('PC_QUESTION_CLICK_BLOCKED');}
    if(url.origin!==allowedOrigin||!['http:','https:'].includes(url.protocol)||genericIrreversibleUrl(url)||forbidden.test(url.pathname)||mutationQuery(url))fail('PC_QUESTION_CLICK_BLOCKED');
    return url.href;
  }
  if(!['button','summary'].includes(m.tag)&&!['button','tab','menuitem'].includes(m.role)&&!m.genericInteraction)fail('PC_QUESTION_CLICK_BLOCKED');
  if(/지원\s*하기|\bapply\b/i.test(m.name))fail('PC_QUESTION_CLICK_BLOCKED');
  if(m.role!=='tab'&&m.tag!=='summary'&&!navigation.test(m.name))fail('PC_QUESTION_CLICK_BLOCKED');
  return null;
}

export async function installQuestionReadPolicy({page,allowedOrigin,readOrigins=[],assertPublicUrl,assertCurrent,
  allowLoopbackForTest=false}){
  if(!allowLoopbackForTest&&typeof assertPublicUrl!=='function')fail('PC_QUESTION_EGRESS_REQUIRED');
  const context=page.context(),origins=new Set([allowedOrigin,...readOrigins]);
  const audit={readOnly:true,allowedReadRequests:0,blockedWriteRequests:0,allowedWriteRequests:0,unreadReasons:[]};
  let closed=false;
  const blocked=code=>{if(!audit.unreadReasons.includes(code))audit.unreadReasons.push(code);};
  const validUrl=async value=>{
    const url=new URL(value);genericOrigin(value,allowLoopbackForTest);
    if(allowLoopbackForTest&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))fail('PC_QUESTION_TEST_LOCAL_ONLY');
    if(!allowLoopbackForTest)await assertPublicUrl(value);
    // 로그인 화면의 GET은 읽어야 수동 로그인으로 전환할 수 있다. 인증 POST는 아래에서 차단한다.
    if(genericIrreversibleUrl(url)||mutationPath.test(url.pathname)||mutationQuery(url))fail('PC_QUESTION_REQUEST_BLOCKED');
    await assertCurrent();if(closed)fail('PC_QUESTION_POLICY_CLOSED');return url;
  };
  const redirect=await createGenericRedirectGuard({context,page,onBlocked:blocked,validateDestination:async value=>{
    const url=await validUrl(value);if(url.origin!==allowedOrigin)fail('PC_QUESTION_ORIGIN_CHANGED');
  }});
  const route=async route=>{
    const request=route.request();
    try{
      if(!reads.has(request.method())&&!mrsReadRequest(request,allowedOrigin)){audit.blockedWriteRequests++;blocked('PC_QUESTION_WRITE_BLOCKED');return route.abort();}
      const url=await validUrl(request.url());await redirect.ensureFrame(request.frame());
      if(!(origins.has(url.origin)&&(!request.isNavigationRequest()||url.origin===allowedOrigin))&&
        !approvedPageAsset(request,allowedOrigin))fail('PC_QUESTION_ORIGIN_CHANGED');
      audit.allowedReadRequests++;return route.continue();
    }catch(error){blocked(/^PC_[A-Z_]+$/.test(error?.message)?error.message:'PC_QUESTION_REQUEST_BLOCKED');return route.abort();}
  };
  await context.route('**/*',route);
  await context.routeWebSocket('**/*',socket=>{blocked('PC_QUESTION_SOCKET_BLOCKED');socket.close();});
  // 실제 submit 이벤트는 GET 폼도 포함하여 막는다. 직접 submit/fetch의 쓰기는 요청 경계가 막는다.
  await context.addInitScript(()=>document.addEventListener('submit',event=>{event.preventDefault();event.stopImmediatePropagation();},true));
  const popup=other=>{if(other!==page){blocked('PC_QUESTION_POPUP_BLOCKED');void other.close().catch(()=>{});}};
  const download=item=>{blocked('PC_QUESTION_DOWNLOAD_BLOCKED');void item.cancel();};
  const dialog=item=>{blocked('PC_QUESTION_DIALOG_BLOCKED');void item.dismiss();};
  context.on('page',popup);page.on('download',download);page.on('dialog',dialog);
  return {audit,close(){closed=true;redirect.close();}};
}
