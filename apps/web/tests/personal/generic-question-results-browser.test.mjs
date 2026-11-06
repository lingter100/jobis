import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

test('공고·편집기의 공통 문항 화면은 저장 원문을 읽고 미확인 범위·분량 단위를 보존한다',async()=>{
  const web=fileURLToPath(new URL('../..',import.meta.url));
  const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{FormCheckPanel}from'./src/features/application-form/FormCheckPanel';createRoot(document.getElementById('root')).render(<FormCheckPanel postingId="p" positionId="j" applicationUrl="https://recruit.example.org/apply" autoStart onUseQuestion={q=>window.selected=q}/>);`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_API_BASE_URL':'"https://jobis.example.test"'},plugins:[{name:'test-auth-and-router',setup(b){
    b.onResolve({filter:/^(next\/navigation|@\/features\/auth\/components\/AuthProvider)$/},args=>({path:args.path,namespace:'test'}));
    b.onLoad({filter:/.*/,namespace:'test'},args=>({contents:args.path==='next/navigation'?`export function useSearchParams(){return new URLSearchParams(location.search)}`:`export function useAuth(){return {status:'authenticated',user:{id:1,nickname:'합성 회원'}}}`}));
  }}]});
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const page=await browser.newPage(),calls=[];
    const workspace={applicationId:'saved-app',title:'합성 공고',positionName:'합성 직무',applicationUrl:'https://recruit.example.org/apply',state:'observed_partial',hasSession:false,
      observation:{contractVersion:'generic-question-observation.v1',coverageVerified:false,collection:{contractVersion:'generic-question-collection.v1',requestId:'r',applicationUrl:'https://recruit.example.org/apply',observedAt:new Date().toISOString(),durationMs:100,coverage:'observed_pages_only',modelRef:'synthetic',unreadReasons:['NEEDS_USER_INPUT'],pages:[{pageUrl:'https://recruit.example.org/essay',pageHash:'a'.repeat(64),questions:[
        {fieldRef:'e1',text:'원문 첫 줄\n두 번째 줄 <script>문자 그대로</script>',maxLength:1000,lengthUnit:'UTF8_BYTE',required:null},
        {fieldRef:'e2',text:'협업 경험을 설명해 주세요.',maxLength:500,lengthUnit:'UTF16',required:true}]}]}}};
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());let body;
      if(!url.pathname.startsWith('/api/'))return route.fulfill({contentType:'text/html; charset=utf-8',body:'<div id="root"></div>'});
      calls.push({path:url.pathname,method:request.method(),body:request.postDataJSON()});
      if(url.pathname.endsWith('/csrf'))body={headerName:'X-CSRF-TOKEN',token:'synthetic'};
      else if(url.pathname.endsWith('/pc-question-devices'))body=[];
      else if(url.pathname.endsWith('/pc-jobs/latest'))body={};
      else if(url.pathname.endsWith('/pc-jobs'))body={state:'cached'};
      else body=workspace;
      return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
    });
    await page.goto('https://jobis.example.test/cover-letters/write/');await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText('협업 경험을 설명해 주세요.',{exact:true}).waitFor();
    assert.equal(calls.filter(c=>c.path.endsWith('/pc-jobs')).length,0);
    assert.equal(calls.some(c=>c.path.includes('/form-checks')),false);
    assert.equal(await page.getByRole('button',{name:'로그인 후 분량까지 확인'}).count(),0);
    assert.match(await page.locator('body').innerText(),/최대 1,000바이트/);
    assert.match(await page.locator('body').innerText(),/필수 여부 미확인/);
    assert.match(await page.locator('body').innerText(),/아직 열지 않은 단계/);
    await page.getByRole('button',{name:'이 문항을 편집기에 사용'}).nth(0).click();
    assert.deepEqual(await page.evaluate(()=>window.selected),{question:workspace.observation.collection.pages[0].questions[0].text,maxLength:0,requiresConfirmation:true});
    await page.getByRole('button',{name:'이 문항을 편집기에 사용'}).nth(1).click();
    assert.deepEqual(await page.evaluate(()=>window.selected),{question:'협업 경험을 설명해 주세요.',maxLength:500,requiresConfirmation:true});
    await page.getByRole('button',{name:'저장 문항 확인·필요 시 수집'}).click();
    await page.getByText('저장된 문항을 불러왔어요. 새 수집이나 로그인은 실행하지 않았습니다.').waitFor();
    assert.equal(new URL(page.url()).pathname,'/cover-letters/write/');
    assert.equal(calls.filter(c=>c.path.endsWith('/pc-jobs')).length,1);
  }finally{await browser.close();}
});
