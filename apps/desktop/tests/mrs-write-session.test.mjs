import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshMrsWriteSession} from '../src/mrs-write-session.mjs';

const base='https://wins21.recruiter.co.kr';
function fixture(status=200){
 let handler,removed=0,forwarded=0,aborted=0;
 const frame={},url=base+'/v1/applicant/resume-form/42?step=2';
 const request=(override={})=>({url:()=>base+'/app/applicant/v2/keepLogin',method:()=>'POST',postData:()=>null,
   redirectedFrom:()=>null,isNavigationRequest:()=>false,frame:()=>frame,...override});
 const route=override=>({request:()=>request(override),fetch:async options=>{assert.equal(options.maxRedirects,0);forwarded++;return {status:()=>status};},
   fulfill:async()=>{},abort:async()=>{aborted++;},fallback:async()=>{}});
 const page={url:()=>url,mainFrame:()=>frame,context:()=>({route:async(_,h)=>handler=h,unroute:async(_,h)=>{assert.equal(h,handler);removed++;}}),
  evaluate:async()=>{await handler(route());return status;}};
 return {page,route,handle:r=>handler(r),counts:()=>({removed,forwarded,aborted})};
}

test('저장 세션 200/401/403을 구분하고 매번 임시 경로 허용을 제거',async()=>{
 for(const status of [200,401,403]){
  const f=fixture(status),r=await refreshMrsWriteSession(f.page);
  assert.equal(r.authenticationRequired,status!==200);
  if(status!==200)assert.equal(r.loginUrl,base+'/v1/applicant/modify-resume/login?jobnoticeSn=42');
  assert.deepEqual(f.counts(),{removed:1,forwarded:1,aborted:0});
 }
});

test('같은 URL이라도 본문·다른 프레임·재요청·페이지 이동은 전달하지 않음',async()=>{
 const f=fixture();
 f.page.evaluate=async()=>{
  for(const override of [{method:()=>'PUT'},{postData:()=>'{}'},{frame:()=>({})},{redirectedFrom:()=>({})},{isNavigationRequest:()=>true}])
    await f.handle(f.route(override));
  await f.handle(f.route());
  await f.handle(f.route());
  return 200;
 };
 await refreshMrsWriteSession(f.page);
 assert.deepEqual(f.counts(),{removed:1,forwarded:1,aborted:6});
});

test('네트워크 장애·서버 오류를 로그인 성공으로 처리하지 않고 개인 오류 원문도 내보내지 않음',async()=>{
 for(const status of [500,302]){
  const f=fixture(status);
  await assert.rejects(refreshMrsWriteSession(f.page),/^Error: PC_SESSION_REFRESH_UNAVAILABLE$/);
  assert.equal(f.counts().removed,1);
 }
 const f=fixture();f.page.evaluate=async()=>{throw Error('private network details');};
 await assert.rejects(refreshMrsWriteSession(f.page),/^Error: PC_SESSION_REFRESH_UNAVAILABLE$/);
 assert.equal(f.counts().removed,1);
 const fake=fixture();fake.page.evaluate=async()=>200;
 await assert.rejects(refreshMrsWriteSession(fake.page),/PC_SESSION_REFRESH_UNAVAILABLE/);
 assert.equal(fake.counts().forwarded,0);
});
