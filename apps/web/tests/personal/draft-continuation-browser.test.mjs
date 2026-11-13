import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

// 실제 화면 컴포넌트의 이벤트를 합성 HTTP 응답으로 시험한다. 실제 기업 저장 증거가 아니다.
test('저장 근거가 있는 행만 단계 연결하고 응답 유실 뒤 같은 부모 요청 재확인',async()=>{
  const web=fileURLToPath(new URL('../..',import.meta.url));
  const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{DraftSavePanel}from'./src/features/auto-apply/components/DraftSavePanel';createRoot(document.getElementById('root')).render(<DraftSavePanel selection={{expectedOwnerId:'1',postingId:'p',positionId:'j',answers:[],files:[],profile:[]}} materials={[]}/>);`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',plugins:[{name:'test-api',setup(b){b.onResolve({filter:/^@\/features\/personal-api$/},()=>({path:'personal-api',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export async function personalRequest(path,signal,method='GET',body){const response=await fetch(path,{signal,method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});if(!response.ok)throw Error('request failed');return response.json();}`}));}}]});
  const browser=await chromium.launch({headless:true});
  const requests=[];let delivered=false,first=true;
  const row={id:'parent',ownerId:'1',postingId:'p',positionId:'j',state:'saved_verified',executionState:'saved_verified',savedInSite:true,
    preparationHash:'a'.repeat(64),approvalHash:'b'.repeat(64),applicationUrl:'https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2',
    preparation:{adapterId:'mrs-step.v1',sectorId:'2',questions:[]},result:{fieldsVerified:2,writeAttempted:true},canRecheck:false,recheck:null,recheckHistory:[],
    nextStep:{available:true,jobId:null,step:'3'}};
  try{
    const page=await browser.newPage();
    await page.route('**/*',async route=>{
      const r=route.request(),path=new URL(r.url()).pathname;
      if(path==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/bundle.js"></script>'});
      if(path==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text});
      if(path==='/automation-drafts/parent/next-step'){
        requests.push(r.postDataJSON());if(first){first=false;return route.abort();}
        delivered=true;return route.fulfill({json:{id:'same-child',state:'queued'}});
      }
      const current={...row,nextStep:delivered?{available:false,jobId:'same-child',step:'3'}:row.nextStep};
      if(path==='/automation-drafts')return route.fulfill({json:[current,{...row,id:'last',nextStep:{available:false,jobId:null,step:null}}]});
      if(path==='/automation-drafts/parent')return route.fulfill({json:current});
      return route.abort();
    });
    await page.goto('https://jobis.example.test/');
    const button=page.getByRole('button',{name:'다음 단계 이어서 확인'});await button.waitFor();assert.equal(await button.count(),1);
    await button.click();await page.getByRole('alert').waitFor();await button.click();
    await page.getByText('다음 단계 작업이 연결됐습니다.',{exact:false}).waitFor();
    assert.equal(await button.count(),0);assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);
    assert.deepEqual(requests[0],{expectedOwnerId:'1',approvalHash:'b'.repeat(64)});
  }finally{await browser.close();}
});
