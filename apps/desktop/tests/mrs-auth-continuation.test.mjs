import test, {before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mrsAuthenticationTarget,continueAuthenticatedMrsEntry} from '../src/mrs-auth-continuation.mjs';
const origin='https://wins21.recruiter.co.kr';
const login=origin+'/v1/applicant/write-resume/login?jobnoticeSn=12345&systemKindCode=MRS2';
const form=origin+'/v1/applicant/resume-form/12345?step=1';
let browser;
before(async()=>{browser=await chromium.launch({headless:true});});
after(async()=>{await browser?.close();});
async function fixture({token=true,status=200,changed=false,empty=false}={}) {
  const context=await browser.newContext(),requests=[];
  let reads=0;
  await context.route('**/*',async route=>{
    const request=route.request();requests.push({url:request.url(),method:request.method()});
    if(request.url().startsWith('https://api-mrs-apl.recruiter.co.kr/')) {
      if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'authorization'}});
      reads++;
      return route.fulfill({status,headers:{'access-control-allow-origin':origin,'access-control-allow-credentials':'true'},json:
        {stepResumeItemAnswerDto:{basicInfoGroupAnswers:empty?{}:{name:changed&&reads>1?'다른 시험자':'합성 시험자',email:'fixture@example.test',mobilePhone:'01000000000'}}}});
    }
    return route.fulfill({contentType:'text/html',body:request.url()===form?'<label>생년월일<input></label>':'<input type="password">'});
  });
  const page=await context.newPage();await page.goto(login);
  if(token)await page.evaluate(()=>localStorage.setItem('nmrs-access-token','SYNTHETIC_NOT_A_CREDENTIAL'));
  return{page,context,requests,reads:()=>reads};
}
test('관찰한 회사·공고 로그인 주소만 지원서 읽기 대상으로 사용',()=>{
  assert.equal(mrsAuthenticationTarget(login,origin).pageUrl,form);
  for(const url of [login+'&jobnoticeSn=99',login+'&next=/submit',login.replace('12345','0'),login.replace('MRS2','MRS1'),login.replace('wins21','other'),login+'#fragment'])
    assert.equal(mrsAuthenticationTarget(url,origin),null);
  assert.equal(mrsAuthenticationTarget(login,'https://other.example.test'),null);
});
test('유효한 기존 지원서만 읽어 같은 지원자로 이동하며 쓰기 요청은 없음',async()=>{
  const f=await fixture();try{
    assert.equal(await continueAuthenticatedMrsEntry(f.page,origin,async()=>{}),true);
    assert.equal(f.page.url(),form);assert.equal(f.reads(),2);
    assert.equal(f.requests.some(r=>!['GET','OPTIONS'].includes(r.method)),false);
    assert.ok(f.requests.filter(r=>r.url.includes('/resume/step1?')).every(r=>r.url.endsWith('recruitNoticeSn=12345')));
  }finally{await f.context.close();}
});
test('인증 없음·미등록·만료·불완전 응답은 기존 로그인 화면 유지',async()=>{
  for(const options of [{token:false},{status:404},{status:401},{empty:true}]){
    const f=await fixture(options);try{
      assert.equal(await continueAuthenticatedMrsEntry(f.page,origin,async()=>{}),false);
      assert.equal(f.page.url(),login);
    }finally{await f.context.close();}
  }
});
test('이동 후 지원자가 달라지면 자동 입력을 넘기지 않음',async()=>{
  const f=await fixture({changed:true});try{
    await assert.rejects(continueAuthenticatedMrsEntry(f.page,origin,async()=>{}),/PC_MRS_AUTH_PRINCIPAL_CHANGED/);
  }finally{await f.context.close();}
});
test('조회 후 승인 철회는 이동 전에 중단',async()=>{
  const f=await fixture();let checks=0;try{
    await assert.rejects(continueAuthenticatedMrsEntry(f.page,origin,async()=>{if(++checks===2)throw Error('CANCELLED');}),/CANCELLED/);
    assert.equal(f.page.url(),login);
  }finally{await f.context.close();}
});
