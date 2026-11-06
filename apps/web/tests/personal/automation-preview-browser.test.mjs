import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

test('PC 앱 화면은 요청 시에만 표시하고 인증·다른 작업·로그아웃 시 버린다',async()=>{
 const web=fileURLToPath(new URL('../..',import.meta.url));
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{AutomationWorkPreview}from'./src/features/auto-apply/components/AutomationWorkPreview';const root=createRoot(document.getElementById('root'));window.renderPreview=jobId=>root.render(<AutomationWorkPreview jobId={jobId}/>);window.renderPreview();`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',plugins:[{name:'test-auth',setup(b){
  b.onResolve({filter:/^@\/features\/auth\/components\/AuthProvider$/},args=>({path:args.path,namespace:'test'}));
  b.onLoad({filter:/.*/,namespace:'test'},()=>({resolveDir:web,contents:`import{useSyncExternalStore}from'react';const subscribe=fn=>{window.addEventListener('test-auth',fn);return()=>window.removeEventListener('test-auth',fn)};export function useAuth(){const loggedIn=useSyncExternalStore(subscribe,()=>window.testLoggedIn);return{status:loggedIn?'authenticated':'guest',user:loggedIn?{id:1}:null}}`}));
 }}]});
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{
  const page=await browser.newPage();let requests=0;
  await page.route('**/*',route=>{requests++;return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});});
  await page.goto('https://jobis.example.test/application-forms/');
  await page.evaluate(()=>{
   window.testLoggedIn=true;window.captureCalls=0;window.jobisDesktop={isDesktop:true,version:'synthetic'};
   window.preview={available:true,jobId:'11111111-1111-4111-8111-111111111111',previewId:'22222222-2222-4222-8222-222222222222',revision:0,kind:'generic_question',phase:'observing',captureAllowed:true};
   const canvas=document.createElement('canvas');canvas.width=10;canvas.height=10;window.testImage=canvas.toDataURL('image/jpeg');
   window.jobisAutomation={previewStatus:async()=>({...window.preview}),previewCapture:async()=>{window.captureCalls++;return{...window.preview,capturedAt:new Date().toISOString(),imageDataUrl:window.testImage}}};
  });
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const button=page.getByRole('button',{name:'현재 작업 화면 보기',exact:true});
  await button.waitFor();await page.waitForFunction(()=>!document.querySelector('button').disabled);
  assert.equal(await page.evaluate(()=>window.captureCalls),0);
  await button.click();await page.getByRole('img',{name:'백그라운드에서 처리 중인 지원 페이지'}).waitFor();
  assert.equal(await page.evaluate(()=>window.captureCalls),1);
  assert.equal(requests,1,'이미지는 외부 HTTP 요청 없이 데이터 URL로 표시한다');
  await page.evaluate(()=>{window.preview.phase='authentication';window.preview.captureAllowed=false;window.preview.revision++;});
  await page.getByRole('img').waitFor({state:'detached'});
  await page.getByText('채용 사이트 로그인을 기다리고 있어요. 로그인 화면은 여기 표시하지 않아요.',{exact:true}).waitFor();
  assert.equal(await button.isDisabled(),true);
  await page.evaluate(()=>{window.preview.phase='observing';window.preview.captureAllowed=true;window.preview.revision++;});
  await page.waitForFunction(()=>!document.querySelector('button').disabled);
  await button.click();await page.getByRole('img').waitFor();
  await page.evaluate(()=>window.renderPreview('33333333-3333-4333-8333-333333333333'));
  await page.getByRole('img').waitFor({state:'detached'});assert.equal(await button.isDisabled(),true);
  await page.evaluate(()=>{window.testLoggedIn=false;window.dispatchEvent(new Event('test-auth'));});
  await page.getByRole('region',{name:'백그라운드 작업 화면'}).waitFor({state:'detached'});
 }finally{await browser.close();}
});
