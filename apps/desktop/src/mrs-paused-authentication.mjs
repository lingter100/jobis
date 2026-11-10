import {setTimeout as wait} from 'node:timers/promises';
import {mrsTarget,readMrsStep} from './mrs-transfer.mjs';
import {captureInputState,inputSessionPolicy,InputSiteSessions} from './input-site-session.mjs';
import {inputAuthenticationRequired} from './input-authentication.mjs';
import {genericPlanDigest,genericRequire} from './generic-action-policy.mjs';

/** 살아 있는 양식은 닫지 않고 별도 로그인 창의 같은 지원자 인증만 연결한다. */
export async function restorePausedMrsAuthentication({row,device,store,openLogin,check,signal,notify=(_state,_message)=>{},pollMs=1000}){
 const state=row.journal.protocol;
 if(state?.adapter!=='mrs-step.v1')return false;
 const page=row.session.page,target=mrsTarget(page.url()),before=state.before.principal;
 genericRequire(target.pageUrl===state.target.pageUrl&&row.device.ownerId===device.ownerId&&
  row.device.deviceId===device.deviceId&&row.job.ownerId===device.ownerId,'PC_MRS_AUTH_PRINCIPAL_CHANGED');
 await check();
 // keepLogin 성공은 조회 JWT 갱신이 아니다. 이미 만료된 토큰으로 남은 값을 입력하지 않는다.
 const expired=await row.session.page.evaluate(()=>{
  try{const token=localStorage.getItem('nmrs-access-token');if(!token)return true;
   const payload=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
   return !Number.isFinite(payload.exp)||payload.exp*1000<=Date.now();
  }catch{return true;}
 });
 if(state.searchAuthenticationFailure?.code!=='PC_LOGIN_EXPIRED'&&!expired)return false;
 const identity=value=>{
  const info=value?.stepResumeItemAnswerDto?.basicInfoGroupAnswers;
  genericRequire(value?.recruitNoticeSn===Number(target.notice)&&info&&
   ['name','email','mobilePhone'].every(k=>typeof info[k]==='string'&&info[k].trim()),'PC_MRS_AUTH_PRINCIPAL_CHANGED');
  return genericPlanDigest({notice:value.recruitNoticeSn,name:info.name,email:info.email,mobilePhone:info.mobilePhone});
 };
 const expected=identity(before),policy=inputSessionPolicy(page.url()),originalReceipts=genericPlanDigest(row.receipts);
 const current=async()=>{signal.throwIfAborted();await check();genericRequire(!page.isClosed()&&page.url()===target.pageUrl,'PC_MRS_AUTH_TARGET_CHANGED');};
 await current();const initial=await captureInputState(page,policy);
 const loginUrl=policy.origin+'/v1/applicant/modify-resume/login?jobnoticeSn='+target.notice+'&systemKindCode=MRS2';
 let login;
 try{
  notify('waiting_auth','입력 중인 창은 그대로 보관했어요. 별도 로그인 창에서 인증하면 남은 항목을 이어갑니다.');
  login=await openLogin(loginUrl,signal,initial);
  while(true){
   await current();genericRequire(!login.page.isClosed(),'PC_LOGIN_WINDOW_CLOSED');
   genericRequire(new URL(login.page.url()).origin===policy.origin,'PC_INPUT_ORIGIN_CHANGED');
   if(login.page.url()!==policy.origin+'/v1/applicant/resume-form/'+target.notice+'?step=1'||await inputAuthenticationRequired(login.page,policy.origin)){
    await wait(pollMs,undefined,{signal});continue;
   }
   const principal=await readMrsStep(login.page,mrsTarget(login.page.url()),'principal');
   genericRequire(identity(principal)===expected,'PC_MRS_AUTH_PRINCIPAL_CHANGED');
   const authenticated=await captureInputState(login.page,policy),tokens=authenticated.origins
    .filter(o=>o.origin===policy.origin).flatMap(o=>o.localStorage.filter(v=>v.name==='nmrs-access-token'));
   genericRequire(tokens.length===1&&tokens[0].value,'PC_LOGIN_REQUIRED');await current();
   // 지원서 값·파일 상태는 복사하지 않는다. 사이트 인증 한 개와 제한된 쿠키만 같은 PC에 보관한다.
   const auth={cookies:authenticated.cookies,origins:[{origin:policy.origin,localStorage:tokens}]};
   await page.context().addCookies(auth.cookies);
   await page.evaluate(values=>{for(const v of values)localStorage.setItem(v.name,v.value);},tokens);
   await new InputSiteSessions(store).save(device,row.job.applicationUrl,auth);await current();
   genericRequire(genericPlanDigest(row.receipts)===originalReceipts,'PC_GENERIC_RESUME_EVIDENCE_CHANGED');
   const failed=row.receipts.at(-1);
   row.journal.authRecoveries??=[];row.journal.authRecoveries.push({at:Date.now(),samePrincipal:true,
    existingPagePreserved:true,formWrites:0,...(failed?.errorCode==='PC_INPUT_SEARCH_REQUIRES_REVIEW'?{failedOperationId:failed.operationId}:{})});
   delete state.searchAuthenticationFailure;
   await store.write('generic-job-'+row.job.id,row.journal);
   notify('observing','로그인을 연결했어요. 기존 입력을 확인한 뒤 남은 항목만 이어갑니다.');
   return true;
  }
 }finally{await login?.close().catch(()=>{});}
}
