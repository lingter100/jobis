import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {restorePausedMrsAuthentication} from '../src/mrs-paused-authentication.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';
import {InputSiteSessions} from '../src/input-site-session.mjs';

const origin='https://wins21.recruiter.co.kr',form=origin+'/v1/applicant/resume-form/12345?step=2';
let browser;
before(async()=>{browser=await chromium.launch({headless:true});});
after(async()=>{await browser?.close();});
async function fixture(mode='same'){
 const contexts=[],requests=[],values=new Map(),abort=new AbortController();
 const expiry=new Date(Date.now()+3600_000).toISOString();
 const principal={recruitNoticeSn:12345,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{
  name:'합성 시험자',email:'fixture@example.test',mobilePhone:'01000000000'}}};
 const handler=async route=>{
  const req=route.request();requests.push({method:req.method(),url:req.url()});
  if(req.url().startsWith('https://api-mrs-apl.recruiter.co.kr/')){
   const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'authorization'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const body=structuredClone(principal);if(mode==='other')body.stepResumeItemAnswerDto.basicInfoGroupAnswers.email='other@example.test';
   return route.fulfill({headers,json:body});
  }
  return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><label>미저장 학력<input value="보존할 원문"></label>'});
 };
 const create=async url=>{const context=await browser.newContext();contexts.push(context);await context.route('**/*',handler);
  const page=await context.newPage();await page.goto(url);return{context,page};};
 const {page,context}=await create(form);
 await page.evaluate(()=>localStorage.setItem('nmrs-access-token','SYNTHETIC_OLD_NOT_A_CREDENTIAL'));
 const device={ownerId:'6',deviceId:'test-device',expiresAt:new Date(Date.now()+60000).toISOString()};
 const receipts=[{operationId:'failed-search',errorCode:'PC_INPUT_SEARCH_REQUIRES_REVIEW'}];
 const row={device,job:{id:'test-job',ownerId:'6',applicationUrl:form},session:{page},receipts,
  journal:{receipts,protocol:{adapter:'mrs-step.v1',target:mrsTarget(form),before:{principal},searchAuthenticationFailure:{code:'PC_LOGIN_EXPIRED'}}}};
 const store={read:async key=>values.get(key),write:async(key,value)=>values.set(key,structuredClone(value))};
 let loginClosed=false;
 const options={row,device,store,signal:abort.signal,check:async()=>{},pollMs:1,openLogin:async()=>{
  const login=await create(origin+'/v1/applicant/resume-form/12345?step=1');
  await login.page.evaluate(({mode,expiry})=>{localStorage.setItem('nmrs-access-token','SYNTHETIC_NEW_NOT_A_CREDENTIAL');localStorage.setItem('draft-cache','must-not-copy');
   if(mode!=='missingExpiry')localStorage.setItem('session-expires',mode==='expiredMetadata'?'2020-01-01T00:00:00.000Z':expiry);},{mode,expiry});
  if(mode==='cancel')abort.abort(Error('CANCELLED'));
  // 만료 시각이 지난 로그인 창은 아직 로그인 전으로 보고 계속 기다린다. 기다리는 동안 취소한다.
  if(mode==='expiredMetadata')setTimeout(()=>abort.abort(Error('CANCELLED')),400);
  return{page:login.page,close:async()=>{loginClosed=true;await login.context.close();}};
 }};
 return{row,page,context,requests,options,store,device,expiry,loginClosed:()=>loginClosed,close:async()=>{for(const c of contexts)await c.close();}};
}

test('검색 재인증은 같은 지원자의 인증만 전달하고 미저장 원문·영수증을 보존한다',async()=>{
 const f=await fixture();try{
  const before=JSON.stringify(f.row.receipts);assert.equal(await restorePausedMrsAuthentication(f.options),true);
  assert.equal(f.page.isClosed(),false);assert.equal(f.page.url(),form);assert.equal(await f.page.locator('input').inputValue(),'보존할 원문');
  assert.equal(JSON.stringify(f.row.receipts),before);assert.equal(f.loginClosed(),true);
  assert.equal(await f.page.evaluate(()=>localStorage.getItem('nmrs-access-token')),'SYNTHETIC_NEW_NOT_A_CREDENTIAL');
  assert.equal(await f.page.evaluate(()=>localStorage.getItem('session-expires')),f.expiry);
  assert.equal(await f.page.evaluate(()=>localStorage.getItem('draft-cache')),null);
  const saved=await new InputSiteSessions(f.store).load(f.device,form);
  assert.deepEqual(saved.origins[0].localStorage.map(v=>v.name),['nmrs-access-token','session-expires']);
  assert.equal(saved.origins[0].localStorage[1].value,f.expiry);
  assert.equal(f.row.journal.authRecoveries[0].failedOperationId,'failed-search');
  assert.equal(f.row.journal.protocol.searchAuthenticationFailure,undefined);
  assert.equal(f.requests.some(r=>!['GET','OPTIONS'].includes(r.method)),false);
 }finally{await f.close();}
});
for(const mode of ['other','cancel','expiredMetadata'])test(`검색 재인증 ${mode}: 기존 창과 원문을 유지하고 인증 전송을 중단한다`,async()=>{
 const f=await fixture(mode);try{
  await assert.rejects(restorePausedMrsAuthentication(f.options),mode==='other'?/PC_MRS_AUTH_PRINCIPAL_CHANGED/:mode==='cancel'?/CANCELLED/:/CANCELLED|aborted/);
  assert.equal(f.page.isClosed(),false);assert.equal(await f.page.locator('input').inputValue(),'보존할 원문');
  assert.equal(await f.page.evaluate(()=>localStorage.getItem('nmrs-access-token')),'SYNTHETIC_OLD_NOT_A_CREDENTIAL');
  assert.equal(await f.page.evaluate(()=>localStorage.getItem('session-expires')),null);
  assert.equal(await new InputSiteSessions(f.store).load(f.device,form),undefined);
  assert.equal(f.row.journal.authRecoveries,undefined);assert.equal(f.loginClosed(),true);
  assert.equal(f.requests.some(r=>!['GET','OPTIONS'].includes(r.method)),false);
 }finally{await f.close();}
});

test('검색 실패가 없어도 만료된 조회 토큰은 남은 입력 전에 같은 지원자 재인증으로 연결한다',async()=>{
 const f=await fixture();try{
  delete f.row.journal.protocol.searchAuthenticationFailure;
  await f.page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic.'+btoa(JSON.stringify({exp:1}))+'.not_a_credential'));
  assert.equal(await restorePausedMrsAuthentication(f.options),true);
  assert.equal(await f.page.locator('input').inputValue(),'보존할 원문');assert.equal(f.page.isClosed(),false);
  assert.equal(f.requests.some(r=>!['GET','OPTIONS'].includes(r.method)),false);
 }finally{await f.close();}
});

test('예전 토큰 전용 보관본을 연결할 때 없는 사이트 시각을 생성하지 않는다',async()=>{
 const f=await fixture('missingExpiry');try{
  assert.equal(await restorePausedMrsAuthentication(f.options),true);
  assert.equal(await f.page.evaluate(()=>localStorage.getItem('session-expires')),null);
  assert.equal(await f.page.locator('input').inputValue(),'보존할 원문');
  const saved=await new InputSiteSessions(f.store).load(f.device,form);
  assert.deepEqual(saved.origins[0].localStorage.map(v=>v.name),['nmrs-access-token']);
 }finally{await f.close();}
});

test('유효한 조회 토큰과 검색 오류가 없으면 로그인과 입력을 반복하지 않는다',async()=>{
 const f=await fixture();try{
  delete f.row.journal.protocol.searchAuthenticationFailure;
  await f.page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic.'+btoa(JSON.stringify({exp:Date.now()/1000+3600}))+'.not_a_credential'));
  const count=f.requests.length;assert.equal(await restorePausedMrsAuthentication(f.options),false);
  assert.equal(f.requests.length,count);assert.equal(f.row.journal.authRecoveries,undefined);
  assert.equal(await f.page.locator('input').inputValue(),'보존할 원문');
 }finally{await f.close();}
});
