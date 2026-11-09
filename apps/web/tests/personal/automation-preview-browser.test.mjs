import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

test('실제 창은 중단 확인 뒤 조작하고 이어가기 재관찰·만료·종료를 구분하며 캡처를 요청하지 않는다',async()=>{
 const web=fileURLToPath(new URL('../..',import.meta.url));
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{AutomationWorkPreview}from'./src/features/auto-apply/components/AutomationWorkPreview';const root=createRoot(document.getElementById('root'));window.renderControl=jobId=>root.render(<AutomationWorkPreview jobId={jobId}/>);window.renderControl();`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',plugins:[{name:'test-auth',setup(b){
  b.onResolve({filter:/^@\/features\/auth\/components\/AuthProvider$/},args=>({path:args.path,namespace:'test'}));
  b.onLoad({filter:/.*/,namespace:'test'},()=>({resolveDir:web,contents:`import{useSyncExternalStore}from'react';const subscribe=fn=>{window.addEventListener('test-auth',fn);return()=>window.removeEventListener('test-auth',fn)};export function useAuth(){const loggedIn=useSyncExternalStore(subscribe,()=>window.testLoggedIn);return{status:loggedIn?'authenticated':'guest',user:loggedIn?{id:1}:null}}`}));
 }}]});
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{
  const page=await browser.newPage();let requests=0;
  await page.route('**/*',route=>{requests++;return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});});
  await page.goto('https://jobis.example.test/application-forms/');
  await page.evaluate(()=>{
   window.testLoggedIn=true;window.calls=[];window.captureCalls=0;window.jobisDesktop={isDesktop:true,version:'synthetic'};
   window.control={available:true,jobId:'11111111-1111-4111-8111-111111111111',controlId:'22222222-2222-4222-8222-222222222222',revision:0,kind:'generic_question',state:'ai_running'};
   window.jobisAutomation={interactionStatus:async()=>{window.lastPolled={...window.control};return{...window.control};},previewCapture:async()=>{window.captureCalls++;throw Error('unexpected screenshot');},
    takeControl:async request=>{window.calls.push({method:'take',request});window.control={...window.control,state:'pause_requested',revision:1};return{...window.control};},
    returnControl:async request=>{window.calls.push({method:'return',request});window.control={...window.control,state:'resuming',revision:3};return{...window.control};}};
  });
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const take=page.getByRole('button',{name:'직접 수정하기',exact:true});
  await take.waitFor();await page.waitForFunction(()=>!document.querySelector('button').disabled);
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  await take.click();
  await page.getByText('진행 중인 입력·파일 처리·저장이 끝나기를 기다리고 있어요. AI가 안전하게 멈추면 실제 작업 창이 열려요.',{exact:true}).waitFor();
  assert.equal(await take.isDisabled(),true);
  assert.deepEqual(await page.evaluate(()=>window.calls),[{method:'take',request:{jobId:'11111111-1111-4111-8111-111111111111',controlId:'22222222-2222-4222-8222-222222222222',revision:0}}]);
  await page.evaluate(()=>{window.control.state='user_control';window.control.revision=2;});
  const giveBack=page.getByRole('button',{name:'AI 작업 이어가기',exact:true});await giveBack.waitFor();
  await giveBack.click();await page.getByText('수정한 화면을 다시 확인하고 있어요. 확인이 끝나면 AI가 이어서 처리해요.',{exact:true}).waitFor();
  assert.equal(await take.isDisabled(),true);assert.equal(await page.evaluate(()=>window.calls.length),2);
  assert.deepEqual(await page.evaluate(()=>window.calls[1]),{method:'return',request:{jobId:'11111111-1111-4111-8111-111111111111',controlId:'22222222-2222-4222-8222-222222222222',revision:2}});
  await page.evaluate(()=>{window.control.state='needs_review';window.control.revision=4;window.control.reasonCode='PC_INTERACTION_REVIEW_REQUIRED';});
  await page.getByText('직접 수정한 내용이나 페이지 상태를 자동으로 확인하지 못했어요. 승인한 자료와 충돌하는 값을 덮어쓰지 않고 멈췄어요.',{exact:true}).waitFor();
  assert.equal(await take.isDisabled(),true);
  await page.evaluate(()=>{window.control.state='closed';window.control.available=false;window.control.revision=5;});
  await page.waitForFunction(()=>window.lastPolled?.available===false&&window.lastPolled?.reasonCode==='PC_INTERACTION_REVIEW_REQUIRED');
  await page.waitForFunction(()=>document.querySelector('[role="status"]')?.textContent==='직접 수정한 내용이나 페이지 상태를 자동으로 확인하지 못했어요. 승인한 자료와 충돌하는 값을 덮어쓰지 않고 멈췄어요.');
  assert.equal(await page.getByText('이 PC에서 조작할 작업 창이 없어요. 다른 PC에서 실행 중인 작업은 그 PC 앱에서 확인해 주세요.',{exact:true}).count(),0);
  await page.evaluate(()=>{window.control.state='closed';window.control.revision=5;window.control.reasonCode='PC_INTERACTION_CLOSED';});
  await page.getByText('지원 페이지 창이 닫혔어요. 미저장 변경이 남아 있는지는 확인하지 못했어요. 작업 결과를 먼저 확인해 주세요.',{exact:true}).waitFor();
  await page.evaluate(()=>{window.control.revision=6;window.control.reasonCode='PC_INTERACTION_EXPIRED';});
  await page.getByText('작업 시간이 만료돼 이어갈 수 없어요. 기존 입력과 저장 결과를 먼저 확인해 주세요.',{exact:true}).waitFor();
  assert.equal(await take.isDisabled(),true);assert.equal(await page.getByRole('img').count(),0);
  assert.equal(await page.evaluate(()=>window.captureCalls),0);assert.equal(requests,1);
  await page.evaluate(()=>window.renderControl('33333333-3333-4333-8333-333333333333'));
  await page.getByText('이 PC에서 조작할 작업 창이 없어요. 다른 PC에서 실행 중인 작업은 그 PC 앱에서 확인해 주세요.',{exact:true}).waitFor();
  assert.equal(await take.isDisabled(),true);assert.equal(await page.evaluate(()=>window.calls.length),2);
  await page.evaluate(()=>{
    window.renderControl();
    window.control={...window.control,available:true,state:'paused',executionPaused:true,revision:7,reasonCode:undefined};
    window.jobisAutomation.takeControl=async request=>{window.calls.push({method:'held-open',request});window.control={...window.control,state:'user_control',revision:8};return{...window.control};};
    window.jobisAutomation.returnControl=async request=>{window.calls.push({method:'held-close',request});window.control={...window.control,state:'paused',revision:9};return{...window.control};};
  });
  const heldOpen=page.getByRole('button',{name:'보관된 화면 열기',exact:true});await heldOpen.waitFor();
  await heldOpen.click();
  await page.getByRole('status').filter({hasText:'이 창에서는 새 업로드·저장 요청이 차단돼요.'}).waitFor();
  assert.equal(await page.getByText('열린 지원 페이지에서 직접 수정할 수 있어요. 지금은 AI가 조작하지 않아요.',{exact:true}).count(),0);
  await page.getByRole('button',{name:'작업 창 닫기',exact:true}).click();
  await heldOpen.waitFor();assert.equal(await page.getByRole('button',{name:'AI 작업 이어가기',exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.calls.slice(2).map(c=>c.method)),['held-open','held-close']);
  await page.getByText('작업 창을 닫아도 입력·저장·AI 실행은 재개되지 않아요. 다시 실행하려면 작업의 이어가기에서 현재 값과 승인을 확인해야 해요.',{exact:true}).waitFor();
  await page.evaluate(()=>{window.testLoggedIn=false;window.dispatchEvent(new Event('test-auth'));});
  await page.getByRole('region',{name:'지원 페이지 직접 수정'}).waitFor({state:'detached'});
  await page.evaluate(()=>{window.jobisAutomation={previewStatus:async()=>({available:false})};window.testLoggedIn=true;window.dispatchEvent(new Event('test-auth'));});
  await page.getByText('이 앱에는 실제 작업 창을 직접 수정하는 기능이 없어요. 최신 PC 앱으로 업데이트해 주세요.',{exact:true}).waitFor();
 }finally{await browser.close();}
});
