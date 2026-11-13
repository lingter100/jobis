import {test} from 'node:test';import assert from 'node:assert/strict';
import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

test('중단 화면은 영수증 전용·값 보호·기록 없음·조회 실패를 구분하며 실행을 호출하지 않는다',async()=>{
 const web=fileURLToPath(new URL('../..',import.meta.url));
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{InterruptedInputNotice}from'./src/features/auto-apply/components/InterruptedInputNotice';const root=createRoot(document.getElementById('root'));window.mountNotice=jobId=>root.render(<InterruptedInputNotice jobId={jobId}/>);window.mountNotice("job-test");`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic'});
 const browser=await chromium.launch({headless:true});try{
  const page=await browser.newPage();await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));
  await page.goto('https://jobis.example.test/');
  await page.evaluate(()=>{window.calls=[];window.mode='receipts_only';window.jobisAutomation={interruption:async id=>{window.calls.push(['read',id]);if(window.mode==='error')throw Error('private error');return{source:window.mode,confirmedFieldCount:7,transferredFileCount:0,valuesPreserved:window.mode==='protected_values',automaticReplayAllowed:false,persistence:'unverified'};},resumeDraft:()=>{window.calls.push(['write']);}};});
  await page.addScriptTag({content:bundle.outputFiles[0].text});const button=page.getByRole('button',{name:'PC 중단 기록 확인',exact:true});
  await button.click();await page.getByText('남아 있는 입력 확인 기록 7개 · 사이트 저장 여부 미확인',{exact:true}).waitFor();
  await page.getByText('이 PC에는 확인 기록만 남아 있습니다. 복구할 때 중앙 원본과 당시 확인값의 일치 여부를 검사합니다.',{exact:true}).waitFor();
  await page.evaluate(()=>window.mode='protected_values');await button.click();await page.getByText('당시 확인한 값은 이 PC에 보호 보관돼 있습니다.',{exact:true}).waitFor();
  await page.evaluate(()=>window.mode='none');await button.click();await page.getByText('이 PC에 남은 확인 기록이 없습니다. 입력이 없었다는 뜻은 아닙니다.',{exact:true}).waitFor();
  await page.evaluate(()=>window.mode='error');await button.click();await page.getByRole('alert').waitFor();
  assert.equal(await page.getByRole('status').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.calls),Array.from({length:4},()=>['read','job-test']));
  assert.equal((await page.locator('body').innerText()).includes('private error'),false);
  await page.evaluate(()=>{window.jobisAutomation.interruption=()=>new Promise(resolve=>{window.finishOldRead=resolve;});});
  await button.click();await page.getByRole('button',{name:'기록 확인 중',exact:true}).waitFor();
  await page.evaluate(()=>window.mountNotice('job-new'));
  await button.waitFor();assert.equal(await button.isEnabled(),true);
  await page.evaluate(()=>window.finishOldRead({source:'protected_values',confirmedFieldCount:99,transferredFileCount:0,valuesPreserved:true,automaticReplayAllowed:false,persistence:'unverified'}));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.getByRole('status').count(),0);assert.equal(await page.getByRole('alert').count(),0);
 }finally{await browser.close();}
});

test('자료 미선택 상태에서도 현재 회원·공고·직무의 중단 기록만 읽는다',async()=>{
 const web=fileURLToPath(new URL('../..',import.meta.url));
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{InterruptedInputHistory}from'./src/features/auto-apply/components/InterruptedInputHistory';const root=createRoot(document.getElementById('root'));window.mountHistory=props=>root.render(<InterruptedInputHistory {...props}/>);window.mountHistory({ownerId:"1",postingId:"p",positionId:"j"});`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',plugins:[{name:'read-only-test-api',setup(b){b.onResolve({filter:/^@\/features\/personal-api$/},()=>({path:'api',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export async function personalRequest(path,signal){const r=await fetch(path,{signal});if(!r.ok)throw Error('read failed');return r.json();}`}));}}]});
 const browser=await chromium.launch({headless:true});try{
  const page=await browser.newPage(),requests=[];
  const row={id:'mine',ownerId:'1',postingId:'p',positionId:'j',state:'needs_review'};
  await page.route('**/*',r=>{const path=new URL(r.request().url()).pathname;if(path==='/automation-input/jobs'){requests.push(r.request().method());return r.fulfill({json:[row,{...row,id:'another-owner',ownerId:'2'},{...row,id:'another-job',postingId:'other'},{...row,id:'running',state:'applying'}]});}return r.fulfill({contentType:'text/html',body:'<div id="root"></div>'});});
  await page.goto('https://jobis.example.test/');await page.evaluate(()=>{window.jobisDesktop={isDesktop:true};window.jobisAutomation={interruption:async()=>({source:'none',confirmedFieldCount:0,transferredFileCount:0,valuesPreserved:false,automaticReplayAllowed:false,persistence:'unverified'})};});
  await page.addScriptTag({content:bundle.outputFiles[0].text});await page.locator('[data-input-job-id="mine"]').waitFor();
  assert.equal(await page.locator('[data-input-job-id]').count(),1);assert.deepEqual(requests,['GET']);
  await page.getByRole('button',{name:'PC 중단 기록 확인'}).click();await page.getByText('이 PC에 남은 확인 기록이 없습니다. 입력이 없었다는 뜻은 아닙니다.',{exact:true}).waitFor();assert.deepEqual(requests,['GET']);
  await page.evaluate(()=>window.mountHistory({ownerId:'2',postingId:'p',positionId:'j'}));
  await page.locator('[data-input-job-id="another-owner"]').waitFor();
  assert.equal(await page.locator('[data-input-job-id="mine"]').count(),0);
  assert.equal(await page.locator('[data-input-job-id]').count(),1);assert.deepEqual(requests,['GET','GET']);
 }finally{await browser.close();}
});
