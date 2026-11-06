import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

test('저장 문항은 화면 진입부터 표시하고 PC 없이 재사용하며 새 확인만 실행 요청한다',async()=>{
  const web=fileURLToPath(new URL('../..',import.meta.url));
  const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{FormWorkspace}from'./src/features/application-form/FormWorkspace';createRoot(document.getElementById('root')).render(<FormWorkspace/>);`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_API_BASE_URL':'"https://jobis.example.test"'},plugins:[{name:'test-auth-and-router',setup(b){
    b.onResolve({filter:/^(next\/navigation|@\/features\/auth\/components\/AuthProvider)$/},args=>({path:args.path,namespace:'test'}));
    b.onLoad({filter:/.*/,namespace:'test'},args=>({contents:args.path==='next/navigation'?`export function useSearchParams(){return new URLSearchParams(location.search)}`:`export function useAuth(){return {status:'authenticated',user:{id:1,nickname:'합성 회원'}}}`}));
  }}]});
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const page=await browser.newPage();const calls=[];let devices=[];
    const workspace={applicationId:'saved-app',title:'합성 공고',positionName:'합성 직무',applicationUrl:'https://careers.lg.com/apply/detail?id=123',state:'observed_partial',hasSession:false,
      observation:{contractVersion:'private-lg-question-observation.v1',collection:{observedAt:new Date().toISOString(),sectors:[{id:'7',job:'합성 직무',organization:'합성 기업',status:'observed',questions:[{order:1,text:'저장된 합성 지원 동기'}]}]}}};
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());let body;
      if(!url.pathname.startsWith('/api/'))return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
      calls.push({path:url.pathname,method:request.method(),body:request.postDataJSON()});
      if(url.pathname.endsWith('/csrf'))body={headerName:'X-CSRF-TOKEN',token:'synthetic'};
      else if(url.pathname.endsWith('/pc-question-devices'))body=devices;
      else if(url.pathname.endsWith('/pc-jobs/latest'))body={};
      else if(url.pathname.endsWith('/pc-jobs'))body=request.postDataJSON().forceRefresh?{state:'queued',jobId:'new-job',deviceId:'pc'}:{state:'cached'};
      else if(url.pathname.endsWith('/pc-jobs/new-job'))body={state:'queued',jobId:'new-job',deviceId:'pc'};
      else body=workspace;
      return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
    });
    await page.goto('https://jobis.example.test/application-forms/?postingId=p&positionId=j');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText('1. 저장된 합성 지원 동기',{exact:true}).waitFor();
    assert.equal(calls.filter(c=>c.path.endsWith('/pc-jobs')).length,0);
    await page.getByRole('button',{name:'저장 문항 확인·필요 시 수집'}).click();
    await page.getByText('저장된 문항을 불러왔어요. 새 수집이나 로그인은 실행하지 않았습니다.').waitFor();
    assert.deepEqual(calls.filter(c=>c.path.endsWith('/pc-jobs')).map(c=>c.body),[{includeAuthenticated:false,forceRefresh:false}]);
    const authResponse=page.waitForResponse(r=>r.url().endsWith('/pc-jobs') && r.request().postDataJSON()?.includeAuthenticated===true);
    await page.getByRole('button',{name:'로그인 후 분량까지 확인',exact:true}).click();await authResponse;
    await page.getByRole('button',{name:'로그인 후 분량까지 확인',exact:true}).waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('[role="status"]')?.textContent?.includes('저장된 문항'));
    assert.equal(calls.filter(c=>c.path.endsWith('/pc-jobs')).at(-1).body.includeAuthenticated,true);
    devices=[{deviceId:'pc',label:'합성 PC',online:true}];
    await page.reload();await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByRole('option',{name:/합성 PC/}).waitFor({state:'attached'});
    await page.getByRole('button',{name:'지원 사이트에서 새로 확인'}).click();
    await page.getByText('PC에서 작업을 받기를 기다리고 있어요. PC 앱이 켜져 있는지 확인해 주세요.').waitFor();
    assert.deepEqual(calls.filter(c=>c.path.endsWith('/pc-jobs')).at(-1).body,{deviceId:'pc',includeAuthenticated:false,forceRefresh:true});
    assert.equal(calls.some(c=>c.path.includes('/local-questions/')),false);
  }finally{await browser.close();}
});
