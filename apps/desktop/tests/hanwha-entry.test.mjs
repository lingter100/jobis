import test from 'node:test';
import assert from 'node:assert/strict';
import { inputPageRequestAllowed, inputLoginRequestAllowed, inputReadbackRequestAllowed } from '../src/input-page-policy.mjs';
import { enterHanwhaApplication, hanwhaProbeUrl } from '../src/hanwha-entry.mjs';
import { chromium } from 'playwright';
import { openAuthenticatedInput } from '../src/input-authentication.mjs';

const origin='https://www.hanwhain.com';
const api='https://hwadm.hanwhain.com/new-backend/portal';
function request(path,body,options={}){
  const frame={url:()=>options.source??origin+'/portal/apply/recruit/detail?rtSeq=123',page:()=>({mainFrame:()=>frame})};
  return {url:()=>api+path,method:()=>options.method??'POST',isNavigationRequest:()=>options.navigation??false,
    redirectedFrom:()=>options.redirect??null,resourceType:()=>options.type??'xhr',frame:()=>frame,postData:()=>JSON.stringify(body)};
}

test('한화인 공개 상세 화면의 확인된 조회 POST만 허용한다',()=>{
  for(const [path,body] of [
    ['/api/locale',{system:'portal',locale:'ko'}],
    ['/api/locale/lang-list',{ccLangCd:'ko',cgCdList:['I18N_LANG']}],
    ['/api/rcRecruit/get-rcrt',{rtSeq:123,hidnKey:null,langCd:'ko'}],
  ])assert.equal(inputPageRequestAllowed(request(path,body),origin),true,path);
});

test('한화인 조회 예외는 다른 공고·출처·쓰기·재조회 권한으로 확장되지 않는다',()=>{
  const body={rtSeq:123,hidnKey:null,langCd:'ko'};
  for(const r of [request('/api/rcRecruit/get-rcrt',{...body,rtSeq:124}),request('/api/rcRecruit/get-rcrt',{...body,save:true}),
    request('/api/rmResume/code',body),request('/api/rcRecruit/get-rcrt',body,{source:'https://other.test/portal/apply/recruit/detail?rtSeq=123'}),
    request('/api/rcRecruit/get-rcrt',body,{navigation:true}),request('/api/rcRecruit/get-rcrt',body,{redirect:{}})])
    assert.equal(inputPageRequestAllowed(r,origin),false);
  assert.equal(inputReadbackRequestAllowed(request('/api/rcRecruit/get-rcrt',body),origin),false);
});

test('한화인 로그인 예외는 로그인 화면의 정확한 인증 API만 허용하고 본문을 읽지 않는다',()=>{
  const login=request('/api/login',{}, {source:origin+'/portal/login/login'});
  let reads=0;login.postData=()=>{reads++;throw Error('인증 본문 접근 금지');};
  assert.equal(inputLoginRequestAllowed(login,origin),true);
  assert.equal(inputPageRequestAllowed(login,origin),false);
  assert.equal(inputLoginRequestAllowed(request('/api/rmResume/save',{}, {source:origin+'/portal/login/login'}),origin),false);
  assert.equal(inputLoginRequestAllowed(request('/api/login',{}),origin),false);
  assert.equal(reads,0);
});

test('한화인 기존 지원서 조회와 수동 작성 화면은 같은 공고에만 묶는다',()=>{
  const source=origin+'/portal/apply/recruit/detail?rtSeq=123';
  assert.equal(inputPageRequestAllowed(request('/api/rmResume/agreement-exists/123/456',{}),origin),true);
  assert.equal(inputPageRequestAllowed(request('/api/rmResume/agreement-exists/124/456',{}),origin),false);
  assert.equal(inputPageRequestAllowed(request('/api/rmResume/agreement-exists/123/456',{save:true}),origin),false);
  assert.equal(hanwhaProbeUrl(source,origin+'/portal/apply/recruit/apply/123/456'),origin+'/portal/apply/recruit/apply/123/456');
  for(const target of [origin+'/portal/apply/recruit/apply/124/456',origin+'/portal/apply/recruit/apply/123/456?change=true','https://other.test/portal/apply/recruit/apply/123/456'])
    assert.equal(hanwhaProbeUrl(source,target),source);
});

test('공식 대기열 통신은 수동 로그인 창에만 허용하고 인증·대기열 본문을 읽지 않는다',()=>{
  let reads=0;
  const queue=(path='/vwr/get',source=origin+'/portal/login/login')=>{
    const r=request('/api/unused',{}, {source});r.url=()=>'https://waiting.hanwhain.com'+path;
    r.postData=()=>{reads++;throw Error('본문 접근 금지');};return r;
  };
  for(const name of ['preqenter','preqalive','get','enter','alive','cancel','complete'])
    assert.equal(inputLoginRequestAllowed(queue('/vwr/'+name),origin),true);
  assert.equal(inputPageRequestAllowed(queue(),origin),false);
  assert.equal(inputReadbackRequestAllowed(queue(),origin),false);
  assert.equal(inputLoginRequestAllowed(queue('/vwr/unknown'),origin),false);
  assert.equal(inputLoginRequestAllowed(queue('/vwr/get',origin+'/portal/apply/recruit/detail?rtSeq=123'),origin),false);
  assert.equal(reads,0);
});

test('한화인 공식 지원 버튼을 누르면 로그인 진입까지 이어지고 다른 화면에서는 누르지 않는다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();let writes=0;
    await page.route('**/*',route=>{
      if(route.request().method()!=='GET'){writes++;return route.abort();}
      return route.fulfill({contentType:'text/html; charset=utf-8',body:new URL(route.request().url()).pathname.includes('/detail')
        ? '<button onclick="location.href=\'/portal/login/login\'">지원하기</button>' : '<input type="password">'});
    });
    await page.goto(origin+'/portal/apply/recruit/detail?rtSeq=123');
    await enterHanwhaApplication(page,new AbortController().signal);
    await page.waitForURL('**/portal/login/login');assert.equal(writes,0);
    await enterHanwhaApplication(page,new AbortController().signal);
    assert.equal(new URL(page.url()).pathname,'/portal/login/login');
    await page.goto(origin+'/portal/apply/recruit/detail?rtSeq=123');
    const controller=new AbortController();controller.abort();
    await assert.rejects(enterHanwhaApplication(page,controller.signal),{name:'AbortError'});
    assert.equal(new URL(page.url()).pathname,'/portal/apply/recruit/detail');
  }finally{await browser.close();}
});

test('로그인 후 양식이 준비되지 않아도 창을 보존하고 같은 공고의 수동 진입을 읽기로 확인한다',async()=>{
  const source=origin+'/portal/apply/recruit/detail?rtSeq=123',form=origin+'/portal/apply/recruit/apply/123/456';
  const empty={cookies:[],origins:[]},signed={cookies:[],origins:[{origin,localStorage:[{name:'fixture',value:'synthetic'}]}]};
  let current=source,loginClosed=0,probes=0,saved=0,notifyFirst;
  const firstProbe=new Promise(resolve=>notifyFirst=resolve),events=[];
  const page=(url,state)=>({url:typeof url==='function'?url:()=>url,frames:()=>[],isClosed:()=>false,context:()=>({storageState:async()=>state})});
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),2000);
  const pending=openAuthenticatedInput({job:{applicationUrl:source,postingId:'p',positionId:'r'},device:{ownerId:'1'},
    sessions:{load:async()=>null,save:async()=>saved++},check:async()=>{},signal:controller.signal,pollMs:1,
    authChanged:async waiting=>events.push(waiting),capture:async()=>({close:async()=>{}}),
    openPage:async url=>{
      probes++;
      if(probes===1)return {page:page(origin+'/portal/login/login',empty),close:async()=>{}};
      if(probes===2){notifyFirst();throw Error('PC_INPUT_FORM_NOT_READY');}
      assert.equal(url,form);return {page:page(url,signed),close:async()=>{}};
    },
    openLogin:async()=>({page:page(()=>current,signed),close:async()=>loginClosed++}),
  });
  try{
    await firstProbe;await new Promise(resolve=>setTimeout(resolve,10));assert.equal(loginClosed,0);assert.equal(saved,0);
    current=form;const result=await pending;assert.equal(result.page.url(),form);
    assert.deepEqual(events,[true,false]);assert.equal(loginClosed,1);assert.equal(saved,1);assert.equal(probes,3);
  }finally{clearTimeout(timeout);controller.abort();await pending.catch(()=>{});}
});
