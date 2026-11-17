import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');
const web=fileURLToPath(new URL('../..',import.meta.url)),origin='https://jobis.example.test';
const local='22222222-2222-4222-8222-222222222222',remote='11111111-1111-4111-8111-111111111111';
const devices=[{deviceId:remote,label:'Windows PC',online:true,capabilities:['generic-action.v1']},{deviceId:local,label:'Windows PC',online:true,capabilities:['generic-action.v1']}];
const stubs={
  './GenericCompletionSummary':`export function GenericCompletionSummary(){return null}`,
  './GenericPauseNotice':`export function GenericPauseNotice(){return null}`,
};
const bundle=await build({stdin:{contents:`import React from'react';import{createRoot}from'react-dom/client';import{InputJobPanel}from'./src/features/auto-apply/components/InputJobPanel';const root=createRoot(document.getElementById('root'));window.mount=()=>root.render(<InputJobPanel selection={{expectedOwnerId:window.owner,postingId:'p',positionId:'j',answers:[],files:[],profile:[]}} grants={[]} materials={window.materials??[]} previewHash={window.previewHash} targetSummary={window.targetSummary} onObserved={()=>{}}/>);window.mount();`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_API_BASE_URL':JSON.stringify(origin)},plugins:[{name:'stubs',setup(b){b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'tsx',resolveDir:web}));}}]});

async function setup(browser,options={}){
  const page=await browser.newPage();await page.clock.install();page.setDefaultTimeout(2500);
  const state={devices:[...devices],posts:[],unexpected:[],...options};
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin){state.unexpected.push(url.origin);return route.abort();}
    if(url.pathname==='/api/v1/auth/csrf')return route.fulfill({json:{headerName:'X-CSRF-TOKEN',token:'synthetic'}});
    if(url.pathname==='/api/v1/pc-question-devices')return route.fulfill({json:state.devices});
    if(url.pathname==='/api/v1/automation-drafts')return route.fulfill({json:[]});
    if(url.pathname==='/api/v1/automation-input/jobs'){
      if(req.method()==='GET')return route.fulfill({json:[]});
      const body=req.postDataJSON();state.posts.push(body);
      if(state.failFirst&&state.posts.length===1)return route.fulfill({status:503,json:{message:'합성 응답 미확인'}});
      return route.fulfill({json:{...body,ownerId:body.expectedOwnerId,state:'queued'}});
    }
    if(url.pathname.startsWith('/api/')){state.unexpected.push(url.pathname);return route.abort();}
    return route.fulfill({contentType:'text/html; charset=utf-8',body:'<div id="root"></div>'});
  });
  await page.goto(origin+'/auto-apply/');
  await page.evaluate(({local,legacy})=>{window.owner='1';window.localIdentity={deviceId:local,ownerId:'1'};window.jobisDesktop={isDesktop:true};window.jobisAutomation=legacy?{}:{currentDevice:async()=>window.localIdentity};}, {local,legacy:options.legacy});
  if(options.approval)await page.evaluate(()=>{window.previewHash='synthetic';window.targetSummary={company:'합성 회사',posting:'합성 공고',position:'합성 직무'};window.materials=[{kind:'profile',materialRef:'synthetic'}];});
  await page.addScriptTag({content:bundle.outputFiles[0].text});return {page,state};
}

test('자동 입력도 현재 앱 PC를 기본 선택하고 사용자가 고른 다른 PC는 갱신 뒤 유지한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser);const select=page.getByLabel('작업할 PC');
    await page.waitForFunction(id=>document.querySelector('select[aria-label="작업할 PC"]')?.value===id,local);
    assert.match(await select.locator('option:checked').innerText(),/이 PC/);
    await select.selectOption(remote);await page.clock.runFor(2100);assert.equal(await select.inputValue(),remote);
    await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/automation-input/jobs'),
      page.getByRole('button',{name:'PC에서 지원 양식 확인',exact:true}).click()]);
    assert.equal(state.posts[0].deviceId,remote);assert.deepEqual(state.unexpected,[]);
  }finally{await browser.close();}
});

test('응답 미확인 재시도는 연결 목록이 바뀌어도 같은 요청과 PC를 유지한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{failFirst:true});const select=page.getByLabel('작업할 PC');
    await page.waitForFunction(id=>document.querySelector('select')?.value===id,local);
    await page.getByRole('button',{name:'PC에서 지원 양식 확인',exact:true}).click();await page.getByRole('alert').waitFor();
    await page.evaluate(id=>window.localIdentity={deviceId:id,ownerId:'1'},remote);await page.clock.runFor(2100);
    assert.equal(await select.inputValue(),local);
    await page.getByRole('button',{name:'같은 양식 확인 요청 다시 확인',exact:true}).click();
    await page.waitForFunction(()=>!document.body.innerText.includes('같은 양식 확인 요청 다시 확인'));
    assert.equal(state.posts.length,2);assert.deepEqual(state.posts[0],state.posts[1]);
  }finally{await browser.close();}
});

test('다른 계정 기기를 기본 선택하지 않고 구버전은 온라인 한 대 기본 선택을 유지한다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser);await page.waitForFunction(id=>document.querySelector('select')?.value===id,local);
    await page.evaluate(()=>{window.owner='2';window.mount();});await page.getByRole('alert').waitFor();
    assert.equal(await page.getByLabel('작업할 PC').inputValue(),'');assert.equal(state.posts.length,0);
    await page.close();
    const old=await setup(browser,{legacy:true,devices:[devices[0],{...devices[1],online:false}]});
    await old.page.waitForFunction(id=>document.querySelector('select')?.value===id,remote);
    assert.equal(await old.page.getByLabel('작업할 PC').inputValue(),remote);
  }finally{await browser.close();}
});

test('자동 기본 기기가 바뀌면 이전 PC에 대한 입력 동의를 다시 사용하지 않는다',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const{page,state}=await setup(browser,{approval:true});
    await page.waitForFunction(id=>document.querySelector('select')?.value===id,local);
    const consent=page.getByRole('checkbox');await consent.check();
    const approve=page.getByRole('button',{name:'이 자료로 PC 자동 입력 승인',exact:true});assert.equal(await approve.isEnabled(),true);
    await page.evaluate(id=>window.localIdentity={deviceId:id,ownerId:'1'},remote);await page.clock.runFor(2100);
    await page.waitForFunction(id=>document.querySelector('select')?.value===id,remote);
    assert.equal(await page.getByLabel('작업할 PC').inputValue(),remote);
    assert.equal(await consent.isChecked(),false);assert.equal(await approve.isDisabled(),true);assert.equal(state.posts.length,0);
  }finally{await browser.close();}
});
