import test, {before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mrsAuthenticationTarget,continueAuthenticatedMrsEntry,continueMrsLoginSuccess} from '../src/mrs-auth-continuation.mjs';
import {openAuthenticatedInput} from '../src/input-authentication.mjs';
const origin='https://wins21.recruiter.co.kr';
const login=origin+'/v1/applicant/write-resume/login?jobnoticeSn=12345&systemKindCode=MRS2';
const form=origin+'/v1/applicant/resume-form/12345?step=1';
let browser;
before(async()=>{browser=await chromium.launch({headless:true});});
after(async()=>{await browser?.close();});
async function fixture({token=true,status=200,changed=false,empty=false,loginUrl=login}={}) {
  const context=await browser.newContext(),requests=[],contexts=[context];
  let reads=0;
  const handler=async route=>{
    const request=route.request();requests.push({url:request.url(),method:request.method()});
    if(request.url().startsWith('https://api-mrs-apl.recruiter.co.kr/')) {
      if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'authorization'}});
      reads++;
      return route.fulfill({status,headers:{'access-control-allow-origin':origin,'access-control-allow-credentials':'true'},json:
        {stepResumeItemAnswerDto:{basicInfoGroupAnswers:empty?{}:{name:changed&&reads>1?'다른 시험자':'합성 시험자',email:'fixture@example.test',mobilePhone:'01000000000'}}}});
    }
    return route.fulfill({contentType:'text/html',body:request.url()===form?'<label>생년월일<input></label>':'<input type="password">'});
  };
  await context.route('**/*',handler);
  const page=await context.newPage();await page.goto(loginUrl);
  if(token)await page.evaluate(()=>localStorage.setItem('nmrs-access-token','SYNTHETIC_NOT_A_CREDENTIAL'));
  const openReadOnly=async url=>{
    const next=await browser.newContext({storageState:await context.storageState()});contexts.push(next);
    await next.route('**/*',handler);const nextPage=await next.newPage();await nextPage.goto(url);
    return{page:nextPage,audit:()=>({readOnly:true,allowedWriteRequests:0}),close:()=>next.close()};
  };
  return{page,context,requests,openReadOnly,reads:()=>reads,close:async()=>{for(const c of contexts)await c.close();}};
}
test('관찰한 회사·공고 로그인 주소만 지원서 읽기 대상으로 사용',()=>{
  assert.equal(mrsAuthenticationTarget(login,origin).pageUrl,form);
  assert.equal(mrsAuthenticationTarget(login.replace('write-resume','modify-resume'),origin).pageUrl,form);
  assert.equal(mrsAuthenticationTarget(login.replace('write-resume','delete-resume'),origin),null);
  for(const url of [login+'&jobnoticeSn=99',login+'&next=/submit',login.replace('12345','0'),login.replace('MRS2','MRS1'),login.replace('wins21','other'),login+'#fragment'])
    assert.equal(mrsAuthenticationTarget(url,origin),null);
  assert.equal(mrsAuthenticationTarget(login,'https://other.example.test'),null);
});
test('수정 화면 진입도 같은 공고의 유효한 기존 작성본만 읽기로 이어간다',async()=>{
  const loginUrl=login.replace('write-resume','modify-resume');
  for(const status of [200,401,404]){
    const f=await fixture({loginUrl,status});let result;
    try{
      result=await continueAuthenticatedMrsEntry(f.page,origin,async()=>{},f.openReadOnly);
      assert.equal(result?.page.url()??null,status===200?form:null);
      assert.equal(f.page.url(),loginUrl);
      assert.equal(f.requests.some(r=>!['GET','OPTIONS'].includes(r.method)),false);
    }finally{await result?.close();await f.close();}
  }
});
test('유효한 기존 지원서만 읽어 같은 지원자로 이동하며 쓰기 요청은 없음',async()=>{
  const f=await fixture();try{
    const result=await continueAuthenticatedMrsEntry(f.page,origin,async()=>{},f.openReadOnly);
    assert.equal(result.page.url(),form);assert.equal(f.page.url(),login);assert.equal(f.reads(),2);
    assert.equal(f.requests.some(r=>!['GET','OPTIONS'].includes(r.method)),false);
    assert.ok(f.requests.filter(r=>r.url.includes('/resume/step1?')).every(r=>r.url.endsWith('recruitNoticeSn=12345')));
  }finally{await f.close();}
});
test('인증 없음·미등록·만료·불완전 응답은 기존 로그인 화면 유지',async()=>{
  for(const options of [{token:false},{status:404},{status:401},{empty:true}]){
    const f=await fixture(options);try{
      assert.equal(await continueAuthenticatedMrsEntry(f.page,origin,async()=>{},f.openReadOnly),null);
      assert.equal(f.page.url(),login);
    }finally{await f.close();}
  }
});
test('이동 후 지원자가 달라지면 자동 입력을 넘기지 않음',async()=>{
  const f=await fixture({changed:true});try{
    await assert.rejects(continueAuthenticatedMrsEntry(f.page,origin,async()=>{},f.openReadOnly),/PC_MRS_AUTH_PRINCIPAL_CHANGED/);
  }finally{await f.close();}
});
test('조회 후 승인 철회는 이동 전에 중단',async()=>{
  const f=await fixture();let checks=0;try{
    await assert.rejects(continueAuthenticatedMrsEntry(f.page,origin,async()=>{if(++checks===2)throw Error('CANCELLED');},f.openReadOnly),/CANCELLED/);
    assert.equal(f.page.url(),login);
  }finally{await f.close();}
});
test('종료된 행동 정책의 모든 요청 차단을 유지하고 새 읽기 연결만 인계',async()=>{
  const f=await fixture();let result,saved=false;
  try {
    await f.context.route('**/*',route=>route.abort());
    result=await openAuthenticatedInput({job:{applicationUrl:origin+'/career/jobs/42'},device:{ownerId:'6'},
      sessions:{load:async()=>null,save:async()=>{saved=true;}},signal:new AbortController().signal,check:async()=>{},
      existingSession:{page:f.page,close:()=>f.context.close()},
      openPage:async()=>{throw Error('UNEXPECTED_ORIGINAL_REOPEN');},openLogin:async()=>{throw Error('UNEXPECTED_LOGIN');},
      openExistingReadback:f.openReadOnly,authChanged:async()=>{},capture:async()=>{throw Error('UNEXPECTED_CAPTURE');}});
    assert.equal(result.page.url(),form);assert.equal(f.page.isClosed(),true);assert.equal(saved,true);
    assert.equal(f.requests.some(r=>!['GET','OPTIONS'].includes(r.method)),false);
  }finally{await result?.close();await f.close();}
});

test('로그인 성공 후 같은 지원자를 새 연결에서 대조하고 공고 화면으로 되돌리지 않는다',async()=>{
  const f=await fixture({token:false});let result,loginClosed=false,openedPublic=0;
  try{
    result=await openAuthenticatedInput({job:{applicationUrl:origin+'/career/jobs/42'},device:{ownerId:'6'},
      sessions:{load:async()=>null,save:async()=>{}},signal:new AbortController().signal,check:async()=>{},pollMs:1,
      existingSession:{page:f.page,close:async()=>{}},
      openPage:async()=>{openedPublic++;throw Error('UNEXPECTED_PUBLIC_REOPEN');},
      openLogin:async()=>{await f.page.evaluate(()=>localStorage.setItem('nmrs-access-token','SYNTHETIC_NOT_A_CREDENTIAL'));
        await f.page.goto(form);return{page:f.page,close:async()=>{loginClosed=true;}};},
      openExistingReadback:f.openReadOnly,authChanged:async()=>{},capture:async page=>{assert.equal(page.url(),form);return{close:async()=>{}};}});
    assert.equal(result.page.url(),form);assert.equal(openedPublic,0);assert.equal(loginClosed,true);
    assert.equal(f.requests.some(r=>!['GET','OPTIONS'].includes(r.method)),false);
  }finally{await result?.close();await f.close();}
});

test('인증 후 다른 공고·다른 지원자·쓰기 연결은 인계하지 않는다',async()=>{
  for(const mode of ['other_notice','changed_principal','write_session']){
    const f=await fixture({changed:mode==='changed_principal'});let result;
    try{
      await f.page.goto(mode==='other_notice'?form.replace('12345','99999'):form);
      const open=async url=>{const session=await f.openReadOnly(url);if(mode==='write_session')session.audit=()=>({readOnly:false,allowedWriteRequests:1});return session;};
      if(mode==='other_notice'){result=await continueMrsLoginSuccess(f.page,login,origin,async()=>{},open);assert.equal(result,null);}
      else await assert.rejects(continueMrsLoginSuccess(f.page,login,origin,async()=>{},open),/PC_MRS_AUTH_/);
    }finally{await result?.close();await f.close();}
  }
});
