import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fairyTarget,readFairyForm} from '../src/fairy-form.mjs';

const target=fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=3');
const form={isSubmitted:false,pages:[{page_idx:3}],forms:[],values:{}};

// 외부 연결 없이 실제 문서 교체로 진행 중인 page.evaluate를 파괴한다.
async function surface(mode){
 const browser=await chromium.launch({headless:true}),page=await browser.newPage();
 const requests=[],navigations=[];let reads=0;
 await page.addInitScript(()=>{sessionStorage.setItem('access_token',JSON.stringify('synthetic'));
  sessionStorage.setItem('workspace',JSON.stringify('synthetic'));});
 await page.route('**/*',async route=>{
  const request=route.request();requests.push({method:request.method(),url:request.url()});
  if(request.url()===target.apiUrl){
   reads++;
   if(mode==='reload_always'||reads===1&&['reload_once','login'].includes(mode)){
    const navigation=page.goto(mode==='login'?'https://kimm.fairy.im/login':target.pageUrl,{waitUntil:'domcontentloaded',timeout:3000});
    navigations.push(navigation);await navigation;await route.abort().catch(()=>{});return;
   }
   return route.fulfill(mode==='unauthorized'?{status:401,body:'{}'}:
    mode==='unavailable'?{status:503,body:'{}'}:{json:form});
  }
  return route.fulfill({contentType:'text/html',body:'<!doctype html><title>합성 읽기 양식</title>'});
 });
 await page.goto(target.pageUrl,{waitUntil:'domcontentloaded'});
 return {page,requests,reads:()=>reads,async close(){await Promise.allSettled(navigations);await browser.close();}};
}

test('읽기 GET 도중 같은 승인 주소로 탐색되면 새 문서에서만 다시 읽는다',{timeout:10000},async()=>{
 const session=await surface('reload_once');try{
  assert.deepEqual(await readFairyForm(session.page,target),form);
  assert.equal(session.reads(),2);
  assert.equal(session.requests.some(request=>request.method!=='GET'),false);
 }finally{await session.close();}
});

test('로그인 이동·401·일반 읽기 오류는 재시도하지 않는다',{timeout:15000},async()=>{
 for(const [mode,code] of [['login','PC_LOGIN_REQUIRED'],['unauthorized','PC_LOGIN_REQUIRED'],['unavailable','PC_FAIRY_READ_FAILED']]){
  const session=await surface(mode);try{
   await assert.rejects(readFairyForm(session.page,target),new RegExp(code));
   assert.equal(session.reads(),1);assert.equal(session.requests.some(request=>request.method!=='GET'),false);
  }finally{await session.close();}
 }
});

test('계속 문서가 교체되는 읽기는 최대 세 번 뒤 중단한다',{timeout:10000},async()=>{
 const session=await surface('reload_always');try{
  await assert.rejects(readFairyForm(session.page,target),/PC_FAIRY_READ_NAVIGATION_UNSTABLE/);
  // 새 문서의 evaluate 시작 전에 context가 교체되면 GET 없이도 한 시도가 소모된다.
  // 세 번을 반드시 전송하는 것이 아니라, 총 시도/전송의 상한을 보장한다.
  assert.ok(session.reads()>=1&&session.reads()<=3);
  assert.equal(session.requests.some(request=>request.method!=='GET'),false);
 }finally{await session.close();}
});
