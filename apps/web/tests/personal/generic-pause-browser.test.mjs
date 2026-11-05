import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

test('현재 PC의 살아 있는 화면만 같은 작업으로 이어가며 재시작 후 자동 재입력 버튼은 제공하지 않는다',async()=>{
  const web=fileURLToPath(new URL('../..',import.meta.url));
  const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{GenericPauseNotice}from'./src/features/auto-apply/components/GenericPauseNotice';const root=createRoot(document.getElementById('root'));window.mount=(id,authorizationActive=true)=>root.render(<GenericPauseNotice key={id} jobId={id} authorizationActive={authorizationActive}/>);window.mount('same-job');`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic'});
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const page=await browser.newPage();await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));await page.goto('https://jobis.example.test/auto-apply');
    await page.evaluate(()=>{window.calls=[];window.available=true;window.jobisDesktop={isDesktop:true};window.jobisAutomation={
      genericPause:async id=>({available:window.available,browserPreserved:window.preserved??window.available,persisted:false}),
      resumeGeneric:async id=>{window.calls.push(id);throw Error('private diagnostic');}};});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const resume=page.getByRole('button',{name:'기존 입력 확인 후 남은 작업 이어가기'});await resume.waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls),[]);await resume.click();await page.getByRole('alert').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls),['same-job']);assert.equal((await page.locator('body').innerText()).includes('private diagnostic'),false);
    await page.evaluate(()=>{window.available=false;window.preserved=true;window.mount('expired-authorization');});
    await page.getByText('미저장 화면은 이 PC 앱에 남아 있지만 현재 쓰기 권한으로 이어갈 수 없습니다. 앱을 종료하면 저장되지 않은 값은 사라집니다.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button').count(),0);
    await page.evaluate(()=>{window.preserved=false;window.mount('closed-job');});
    await page.getByText('이어갈 화면이 없습니다. 이전 입력은 자동 반복하지 않으며 저장 상태 재조회가 필요합니다.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button').count(),0);assert.deepEqual(await page.evaluate(()=>window.calls),['same-job']);
  }finally{await browser.close();}
});
