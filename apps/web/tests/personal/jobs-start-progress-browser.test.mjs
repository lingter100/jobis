import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');
const web=fileURLToPath(new URL('../..',import.meta.url));
const origin='http://127.0.0.1:4275';
const stubs={
  'next/link':`export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}`,
  'next/navigation':`import{useSyncExternalStore}from'react';const subscribe=f=>{window.addEventListener('popstate',f);return()=>window.removeEventListener('popstate',f)};export function useSearchParams(){const search=useSyncExternalStore(subscribe,()=>location.search);return new URLSearchParams(search)};const router={push:href=>{history.pushState({},'',href);window.dispatchEvent(new PopStateEvent('popstate'))}};export function useRouter(){return router}`,
  '@/features/auth/components/AuthProvider':`export function useAuth(){return window.auth}`,
  '@/features/favorites/FavoritesProvider':`export function useFavorites(){return {ids:new Set(),items:[],toggle:()=>{}}}`,
  '@/features/job-posting/api':`export function useJobPostings(){return {status:'ready',data:{items:window.postings}}}`,
  '@/features/application-status/status':`export function useApplicationStatus(){return {status:'ready',rows:[]}}`,
  '@/features/application-status/demo':`export const DEMO=false,DEMO_SAVED=[],DEMO_POSTINGS=[],DEMO_DEADLINES={};export const demoHref=()=>'/demo'`,
  '@/features/recruit-calendar/components/RecruitCalendar':`export function RecruitCalendar(){return null}`,
  '@/features/application-status/components/ApplicationBoard':`export function PageHead({title,children}){return <header><h1>{title}</h1>{children}</header>};export function Ring(){return null}`,
  './ApplicationBoard':`export function Ring(){return null}`,
};
const bundle=await build({stdin:{contents:`import React,{useSyncExternalStore}from'react';import{createRoot}from'react-dom/client';import{JobsBoard}from'./src/features/application-status/components/JobsBoard';import{InProgressPage}from'./src/features/application-status/components/InProgressPage';const root=createRoot(document.getElementById('root'));const subscribe=f=>{window.addEventListener('popstate',f);return()=>window.removeEventListener('popstate',f)};function Screen(){const path=useSyncExternalStore(subscribe,()=>location.pathname);return path.startsWith('/today/in-progress')?<InProgressPage/>:<JobsBoard/>}window.mount=()=>root.render(<Screen/>);window.mount();`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_API_BASE_URL':JSON.stringify(origin)},plugins:[{name:'screen-stubs',setup(b){b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'tsx',resolveDir:web}));}}]});
const position=(id,name)=>({id,name,category:'IT/개발',employmentType:'신입',questions:[]});
const posting=(id='p1',positions=[position('r1','플랫폼 개발')])=>({id,title:'개발자 모집',companyName:id==='p1'?'테스트 기업':'기존 기업',companyType:'기타기업',employmentTypes:['신입'],startAt:'2026-01-01T00:00:00Z',endAt:'2099-12-31T00:00:00Z',positions,applyUrl:'https://careers.example.test'});
const job=(id='job-existing',postingId='p2',positionId='r2',ownerId='1')=>({id,postingId,positionId,ownerId,deviceId:'pc1',state:'queued'});
async function setup(browser,options={}){
  const page=await browser.newPage();await page.clock.install();page.setDefaultTimeout(2500);
  const state={jobs:options.jobs??[job()],devices:options.devices??[{deviceId:'pc1',label:'테스트 PC',online:true}],posts:[],closes:[],requests:[],unexpected:[],...options};
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());state.requests.push([request.method(),url.pathname]);
    if(url.origin!==origin){state.unexpected.push(request.url());return route.abort();}
    if(url.pathname==='/api/v1/auth/csrf')return route.fulfill({json:{token:'local-test',headerName:'X-CSRF-TOKEN'}});
    if(url.pathname==='/api/v1/pc-question-devices')return route.fulfill({json:state.devices});
    const closing=url.pathname.match(/^\/api\/v1\/automation-input\/jobs\/([^/]+)\/close$/);
    if(closing&&request.method()==='POST'){
      const input={jobId:decodeURIComponent(closing[1]),...request.postDataJSON()};state.closes.push(input);
      if(state.close)return state.close(route,input,state);
      state.jobs=state.jobs.map(item=>item.id===input.jobId?{...item,state:input.outcome==='submitted'?'submitted':'cancelled'}:item);
      return route.fulfill({json:state.jobs.find(item=>item.id===input.jobId)});
    }
    if(url.pathname==='/api/v1/automation-input/jobs'){
      if(request.method()==='GET')return route.fulfill({json:state.jobs});
      const body=request.postDataJSON();state.posts.push(body);
      if(state.create)return state.create(route,body,state);
      const created={...body,ownerId:body.expectedOwnerId,state:'queued'};state.jobs.unshift(created);return route.fulfill({json:created});
    }
    if(url.pathname.startsWith('/api/')){state.unexpected.push(request.url());return route.abort();}
    return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
  });
  await page.goto(origin+'/jobs/');await page.evaluate(items=>{window.auth={status:'authenticated',user:{id:1}};window.postings=items;},options.postings??[posting(),posting('p2',[position('r2','기존 직무')])]);
  if('localDevice' in options)await page.evaluate(localDevice=>{window.jobisDesktop={isDesktop:true};window.jobisAutomation={currentDevice:async()=>localDevice};},options.localDevice);
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  return{page,state};
}

test('현재 앱 PC는 이름이 같은 여러 온라인 PC보다 먼저 선택된다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const local='22222222-2222-4222-8222-222222222222',remote='11111111-1111-4111-8111-111111111111';
    const{page,state}=await setup(browser,{localDevice:{deviceId:local,ownerId:'1'},devices:[{deviceId:remote,label:'Windows PC',online:true},{deviceId:local,label:'Windows PC',online:true}]});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.waitForURL('**/today/in-progress/**');
    assert.equal(state.posts.length,1);assert.equal(state.posts[0].deviceId,local);
  }finally{await browser.close();}
});

test('이 앱이 미연결이면 다른 온라인 PC 하나를 조용히 선택하지 않는다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{localDevice:null});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.getByRole('alert').waitFor();
    assert.equal(state.posts.length,0);assert.equal(new URL(page.url()).pathname,'/jobs/');
    await page.getByLabel('지원할 PC').selectOption('pc1');await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();
    await page.waitForURL('**/today/in-progress/**');assert.equal(state.posts[0].deviceId,'pc1');
  }finally{await browser.close();}
});

test('문항 관찰 전 양식 열기 실패는 새 확인 작업으로 다시 시작한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{jobs:[{...job('stopped','p1','r1'),state:'needs_review',errorCode:'PC_INPUT_FORM_NOT_READY'}]});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();
    await page.waitForURL('**/today/in-progress/**');
    assert.equal(state.posts.length,1);
    assert.equal(state.jobs.find(j=>j.id==='stopped').state,'needs_review');
    assert.equal(state.closes.length,0);
  }finally{await browser.close();}
});

test('문항 확인 전 중단 사유와 다시 시작을 지원중에서 바로 제공한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{jobs:[{...job('stopped','p1','r1'),state:'needs_review',errorCode:'PC_INPUT_FORM_NOT_READY'}]});
    await page.evaluate(()=>{history.pushState({},'','/today/in-progress/?jobId=p1&positionId=r1');window.dispatchEvent(new PopStateEvent('popstate'));});
    const retry=page.getByRole('button',{name:'문항 확인 다시 시작',exact:true});await retry.waitFor();
    assert.match(await page.getByRole('complementary',{name:'진행 기록'}).innerText(),/지원서 화면을 열지 못했습니다/);
    await retry.click();await page.getByRole('complementary',{name:'진행 기록'}).getByText('PC 대기 중',{exact:true}).waitFor();
    assert.equal(state.posts.length,1);assert.equal(state.closes.length,0);
  }finally{await browser.close();}
});

test('이미 문항·입력 승인 기록이 있는 중단은 재입력하지 않고 기존 지원으로 이동한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{jobs:[{...job('stopped','p1','r1'),state:'needs_review',errorCode:'PC_INPUT_FORM_NOT_READY',observationId:'observed',approvalId:'approved'}]});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.waitForURL('**/today/in-progress/**');
    assert.equal(state.posts.length,0);assert.equal(await page.getByRole('button',{name:'문항 확인 다시 시작',exact:true}).count(),0);
  }finally{await browser.close();}
});

test('단일 직무 시작은 작업을 한 번 생성하고 지원중에서 새 공고를 선택하며 재조회 후에도 유지한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser);
    await page.getByRole('button',{name:'개발자 모집',exact:true}).first().click();
    await page.getByText('자동 지원 시작',{exact:true}).click();
    await page.waitForURL('**/today/in-progress/**');
    const selection=page.getByRole('navigation',{name:'진행 중인 지원 선택'});await selection.waitFor();
    assert.equal(state.posts.length,1);assert.equal(state.posts[0].postingId,'p1');assert.equal(state.posts[0].positionId,'r1');assert.equal(state.posts[0].expectedOwnerId,'1');
    assert.equal(await selection.getByRole('button').count(),2);
    assert.match(await selection.locator('[aria-pressed="true"]').innerText(),/테스트 기업/);
    await page.clock.runFor(5100);
    assert.match(await selection.locator('[aria-pressed="true"]').innerText(),/테스트 기업/);
    await page.reload();
    await page.evaluate(items=>{window.auth={status:'authenticated',user:{id:1}};window.postings=items;},[posting(),posting('p2',[position('r2','기존 직무')])]);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await selection.waitFor();
    assert.match(await selection.locator('[aria-pressed="true"]').innerText(),/테스트 기업/);
    assert.deepEqual(state.unexpected,[]);
    assert.equal(state.requests.some(([method,path])=>method==='POST'&&/start|approval|action-program/.test(path)),false);
  }finally{await browser.close();}
});

test('복수 직무는 고른 직무를 시작하고 기존 지원 선택과 새 작업 자동 갱신을 유지한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{postings:[posting('p1',[position('r1','플랫폼 개발'),position('r3','데이터 개발')]),posting('p2',[position('r2','기존 직무')])]});
    const start=page.getByRole('button',{name:'자동 지원 시작',exact:true});await start.waitFor();assert.equal(await start.isDisabled(),true);
    await page.getByLabel('자동 지원 직무').selectOption('r3');await start.click();await page.waitForURL('**/today/in-progress/**');
    const selection=page.getByRole('navigation',{name:'진행 중인 지원 선택'});await selection.waitFor();
    assert.equal(state.posts[0].positionId,'r3');assert.match(await selection.locator('[aria-pressed="true"]').innerText(),/데이터 개발/);
    await selection.getByRole('button',{name:/기존 기업/}).click();
    state.jobs=[{...state.jobs[0],id:'newer-job'},...state.jobs.slice(1)];await page.clock.runFor(5100);
    assert.match(await selection.locator('[aria-pressed="true"]').innerText(),/기존 기업/);
    assert.deepEqual(state.unexpected,[]);
  }finally{await browser.close();}
});

test('이미 진행 중인 같은 공고·직무는 PC 조회나 새 생성 없이 재사용한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{jobs:[job('mine','p1','r1'),job()],devices:[]});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.waitForURL('**/today/in-progress/**');
    await page.getByRole('navigation',{name:'진행 중인 지원 선택'}).waitFor();
    assert.equal(state.posts.length,0);assert.equal(state.requests.some(([,path])=>path.includes('pc-question-devices')),false);
  }finally{await browser.close();}
});

test('연속 클릭은 요청 하나만 생성한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser);
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).evaluate(button=>{button.click();button.click();button.click();});
    await page.waitForURL('**/today/in-progress/**');assert.equal(state.posts.length,1);
  }finally{await browser.close();}
});

test('응답이 불명확한 실패는 이동하지 않고 같은 UUID로 다시 확인한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{create:async(route,body,state)=>state.posts.length===1?route.fulfill({status:503,json:{code:'TEMPORARY',message:'시작 응답을 확인하지 못했습니다.'}}):route.fulfill({json:{...body,ownerId:'1',state:'queued'}})});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(new URL(page.url()).pathname,'/jobs/');
    await page.getByRole('button',{name:'같은 시작 요청 다시 확인',exact:true}).click();await page.waitForURL('**/today/in-progress/**');
    assert.equal(state.posts.length,2);assert.deepEqual(state.posts[0],state.posts[1]);
  }finally{await browser.close();}
});

test('명확한 생성 거절은 오류를 표시하고 지원중으로 이동하지 않는다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{create:route=>route.fulfill({status:409,json:{code:'INPUT_DEVICE_BUSY',message:'busy'}})});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').innerText(),/다른 지원/);assert.equal(new URL(page.url()).pathname,'/jobs/');assert.equal(state.posts.length,1);
    assert.equal(await page.getByRole('button',{name:'자동 지원 시작',exact:true}).isEnabled(),true);
  }finally{await browser.close();}
});

test('온라인 PC가 없으면 작업을 만들지 않고 연결을 안내한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{devices:[]});await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').innerText(),/온라인 PC가 없습니다/);assert.equal(state.posts.length,0);
    assert.equal(await page.getByRole('link',{name:'PC 연결 확인'}).getAttribute('href'),'/pc-connect');
  }finally{await browser.close();}
});

test('온라인 PC가 여러 대면 사용자가 선택한 PC에서만 시작한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{devices:[{deviceId:'pc1',label:'첫 PC',online:true},{deviceId:'pc2',label:'둘째 PC',online:true}]});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.getByLabel('지원할 PC').waitFor();assert.equal(state.posts.length,0);
    await page.getByLabel('지원할 PC').selectOption('pc2');await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.waitForURL('**/today/in-progress/**');
    assert.equal(state.posts[0].deviceId,'pc2');assert.equal(state.posts.length,1);
  }finally{await browser.close();}
});

test('요청 도중 계정을 바꾸면 이전 계정의 늦은 응답으로 이동하지 않는다',async()=>{
  const browser=await chromium.launch({headless:true});let release;
  try{
    const{page,state}=await setup(browser,{create:async(route,body)=>{await new Promise(resolve=>release=resolve);return route.fulfill({json:{...body,ownerId:'1',state:'queued'}}).catch(()=>{});}});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.waitForFunction(()=>document.querySelector('button:disabled')?.textContent.includes('시작 확인'));
    while(!release)await new Promise(resolve=>setTimeout(resolve,10));
    await page.evaluate(()=>{window.auth={status:'authenticated',user:{id:2}};window.mount();});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).waitFor();release();await page.clock.runFor(100);
    assert.equal(new URL(page.url()).pathname,'/jobs/');assert.equal(state.posts.length,1);
    assert.equal(await page.getByRole('alert').count(),0);
  }finally{release?.();await browser.close();}
});

test('다른 계정의 생성 응답은 목록 이동에 사용하지 않는다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page}=await setup(browser,{create:(route,body)=>route.fulfill({json:{...body,ownerId:'2',state:'queued'}})});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.getByRole('alert').waitFor();
    assert.equal(new URL(page.url()).pathname,'/jobs/');assert.match(await page.getByRole('alert').innerText(),/확인하지 못했습니다/);
  }finally{await browser.close();}
});

test('로그아웃 상태에서는 시작 요청 대신 로그인 링크를 제공한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser);await page.evaluate(()=>{window.auth={status:'guest',user:null};window.mount();});
    await page.getByRole('link',{name:'로그인하고 자동 지원 시작',exact:true}).waitFor();assert.equal(state.posts.length,0);
    assert.equal(state.requests.some(([,path])=>path.startsWith('/api/')),false);
  }finally{await browser.close();}
});

for(const outcome of ['submitted','withdrawn']){
  test(`시작한 지원을 ${outcome}로 닫아도 다른 지원은 유지하고 같은 공고의 이전 기록을 되살리지 않는다`,async()=>{
    const browser=await chromium.launch({headless:true});
    try{
      const {page,state}=await setup(browser,{jobs:[{...job('prior','p1','r1'),state:'failed'},job()]});
      await page.evaluate(()=>{window.closedJobs=[];window.jobisAutomation={closeGeneric:async id=>window.closedJobs.push(id)};});
      await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.waitForURL('**/today/in-progress/**');
      const created=state.posts[0];state.jobs[0]={...state.jobs[0],state:'needs_review'};await page.clock.runFor(5100);
      const firstLabel=outcome==='submitted'?'지원 완료로 표시':'지원 그만두기';
      await page.getByRole('button',{name:firstLabel,exact:true}).click();assert.equal(state.closes.length,0);
      await page.getByRole('button',{name:'돌아가기',exact:true}).click();assert.equal(state.closes.length,0);
      await page.getByRole('button',{name:firstLabel,exact:true}).click();
      await page.getByRole('button',{name:outcome==='submitted'?'지원 완료로 표시':'그만두기',exact:true}).click();
      const selection=page.getByRole('navigation',{name:'진행 중인 지원 선택'});
      await page.waitForFunction(()=>document.querySelector('nav[aria-label="진행 중인 지원 선택"]')?.textContent.includes('기존 기업')&&!document.querySelector('nav[aria-label="진행 중인 지원 선택"]')?.textContent.includes('테스트 기업'));
      assert.equal(await selection.getByRole('button').count(),1);
      assert.deepEqual(state.closes,[{jobId:created.id,expectedOwnerId:'1',outcome}]);
      assert.deepEqual(await page.evaluate(()=>window.closedJobs),[created.id]);
      assert.equal(state.posts.length,1);assert.deepEqual(state.unexpected,[]);
    }finally{await browser.close();}
  });
}

test('시작한 작업의 종료 실패는 항목을 유지하며 재시도 중 중복 클릭을 차단한다',async()=>{
  const browser=await chromium.launch({headless:true});let release;
  try{
    const {page,state}=await setup(browser,{close:async(route,input,state)=>{
      if(state.closes.length===1)return route.fulfill({status:503,json:{message:'합성 종료 실패'}});
      await new Promise(resolve=>release=resolve);
      state.jobs=state.jobs.map(item=>item.id===input.jobId?{...item,state:'cancelled'}:item);
      return route.fulfill({json:state.jobs.find(item=>item.id===input.jobId)}).catch(()=>{});
    }});
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.waitForURL('**/today/in-progress/**');
    state.jobs[0]={...state.jobs[0],state:'needs_review'};await page.clock.runFor(5100);
    await page.getByRole('button',{name:'지원 그만두기',exact:true}).click();
    const confirm=page.getByRole('button',{name:'그만두기',exact:true});await confirm.click();await page.getByRole('alert').waitFor();
    assert.equal(await page.getByRole('navigation',{name:'진행 중인 지원 선택'}).getByRole('button').count(),2);
    assert.equal(state.closes.length,1);await confirm.evaluate(button=>{button.click();button.click();});
    await page.waitForFunction(()=>document.querySelector('button:disabled')?.textContent==='그만두기');
    assert.equal(state.closes.length,2);assert.equal(await confirm.isDisabled(),true);
    release();release=undefined;
    await page.waitForFunction(()=>document.querySelector('nav[aria-label="진행 중인 지원 선택"]')?.querySelectorAll('button').length===1);
    assert.deepEqual(state.closes[0],state.closes[1]);assert.deepEqual(state.unexpected,[]);
  }finally{release?.();await browser.close();}
});

test('시작한 작업이 실행 중이면 종료 단추와 종료 요청을 만들지 않는다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const {page,state}=await setup(browser);
    await page.getByRole('button',{name:'자동 지원 시작',exact:true}).click();await page.waitForURL('**/today/in-progress/**');
    await page.getByRole('navigation',{name:'진행 중인 지원 선택'}).waitFor();
    assert.equal(await page.getByRole('button',{name:/지원 완료로 표시|지원 그만두기/}).count(),0);
    assert.equal(state.closes.length,0);assert.deepEqual(state.unexpected,[]);
  }finally{await browser.close();}
});
