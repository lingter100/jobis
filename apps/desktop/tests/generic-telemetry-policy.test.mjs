import test from 'node:test';
import assert from 'node:assert/strict';
import {genericWithin,blockedGenericTelemetry,blockedGenericPrefetch,approvedPageAsset,createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {chromium} from 'playwright';

const origin='https://forms.example.test';
const request=url=>({url:()=>url,method:()=>'POST',isNavigationRequest:()=>false,redirectedFrom:()=>null,
 resourceType:()=>'fetch',frame:()=>({url:()=>origin+'/draft'})});
test('주소 검색의 공개 로딩 화면 wasm만 읽고 외부 API·쿼리·쓰기에는 확장하지 않는다',()=>{
 const asset='https://cdn.jsdelivr.net/npm/@lottiefiles/dotlottie-web@0.50.2/dist/dotlottie-player.wasm';
 const get=url=>({...request(url),method:()=>'GET'});
 assert.equal(approvedPageAsset(get(asset),origin),true);
 for(const url of [asset+'?input=private',asset.replace('cdn.jsdelivr.net','other.test'),asset.replace('.wasm','.json'),asset.replace('0.50.2','latest')])
  assert.equal(approvedPageAsset(get(url),origin),false);
 for(const changed of [{method:()=>'POST'},{isNavigationRequest:()=>true},{redirectedFrom:()=>({})},{frame:()=>({url:()=>'https://other.test'})}])
  assert.equal(approvedPageAsset({...get(asset),...changed},origin),false);
});
test('측정 전송 분류는 저장·제출·인증·다른 호스트 요청으로 확장되지 않는다',()=>{
 for(const url of ['https://o123.ingest.us.sentry.io/api/456/envelope/','https://www.google-analytics.com/g/collect'])
  assert.equal(blockedGenericTelemetry(request(url),origin),true);
 for(const url of [origin+'/g/collect','https://sentry.io.evil.test/api/456/envelope/','https://o123.ingest.us.sentry.io/api/456/submit/',
  'https://other.test/g/collect','https://www.google.com/login','https://www.google.com:8443/g/collect'])
  assert.equal(blockedGenericTelemetry(request(url),origin),false);
 const good=request('https://www.google.com/g/collect');
 for(const changed of [{isNavigationRequest:()=>true},{redirectedFrom:()=>({})},{method:()=>'PUT'},{frame:()=>({url:()=>'https://other.test'})}])
  assert.equal(blockedGenericTelemetry({...good,...changed},origin),false);
});
test('광고·사용 측정과 다른 출처의 미리 받기는 보내지 않되 입력 실패로 세지 않는다',()=>{
 for(const url of ['https://api2.amplitude.com/2/httpapi','https://api.amplitude.com/batch','https://px.ads.linkedin.com/wa/',
  'https://www.google.com/rmkt/collect/123/','https://www.google.com/ccm/collect','https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1/',
  'https://ingest.greetinghr.com/v1/track'])
  assert.equal(blockedGenericTelemetry(request(url),origin),true);
 for(const url of ['https://api2.amplitude.com/upload','https://amplitude.com.evil.test/2/httpapi','https://ads.linkedin.com/wa/',
  'https://www.google.com/rmkt/submit','https://doubleclick.net.evil.test/pagead/','https://ingest.greetinghr.com/v1/apply','https://api.greetinghr.com/v1/track'])
  assert.equal(blockedGenericTelemetry(request(url),origin),false);
 const prefetch={...request('https://polyfill.example.test/v3/polyfill.min.js'),method:()=>'GET',resourceType:()=>'other'};
 assert.equal(blockedGenericPrefetch(prefetch,origin),true);
 for(const changed of [{method:()=>'POST'},{resourceType:()=>'fetch'},{isNavigationRequest:()=>true},{redirectedFrom:()=>({})},
  {url:()=>origin+'/draft.js'},{url:()=>'http://polyfill.example.test/a.js'},{frame:()=>({url:()=>'https://other.test'})}])
  assert.equal(blockedGenericPrefetch({...prefetch,...changed},origin),false);
});
test('측정 요청은 외부로 보내지 않고 차단 횟수를 남기며 실제 미승인 저장은 실패한다',async()=>{
 const browser=await chromium.launch({headless:true});let policy;
 try{
  const context=await browser.newContext(),page=await context.newPage();
  await page.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<input aria-label="name">'}));
  await page.goto(origin+'/draft');await page.unroute(origin+'/**');
  policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,assertCurrent:async()=>{},assertPublicUrl:async()=>{},
   authorize:async plan=>({requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+20000).toISOString()})});
  const fetchBlocked=url=>page.evaluate(async url=>{try{await fetch(url,{method:'POST',body:'synthetic'});return false;}catch{return true;}},url);
  let lease=await policy.checkAction({operation:'fill'});await lease.consume();
  assert.equal(await fetchBlocked('https://o123.ingest.us.sentry.io/api/456/envelope/'),true);
  assert.deepEqual(await lease.verify(),{writeRequests:0,requestHashes:[],blockedTelemetryRequests:1});await lease.close();
  lease=await policy.checkAction({operation:'fill'});await lease.consume();
  assert.equal(await fetchBlocked(origin+'/save'),true);
  await assert.rejects(()=>lease.verify(),/BLOCKED_OR_EXPIRED/);await lease.close();
 }finally{await policy?.close();await browser.close();}
});

test('끝나지 않는 확인은 정한 시간 뒤 대체값으로 넘어가고 빠른 결과는 그대로 쓴다',async()=>{
 assert.equal(await genericWithin(new Promise(()=>{}),50,false),false);
 assert.equal(await genericWithin(Promise.resolve(true),1000,false),true);
 assert.equal(await genericWithin(undefined,1000,false),undefined);
 await assert.rejects(genericWithin(Promise.reject(Error('X')),1000,false),/X/);
});
