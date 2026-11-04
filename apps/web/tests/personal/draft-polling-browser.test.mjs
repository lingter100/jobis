import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

test('자료 선택 재렌더와 범위 변경 뒤 초안 조회 타이머는 하나이고 종료하면 멈춘다',async()=>{
  const web=fileURLToPath(new URL('../..',import.meta.url));
  const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{DraftSavePanel}from'./src/features/auto-apply/components/DraftSavePanel';const root=createRoot(document.getElementById('root'));window.renderScope=scope=>root.render(<DraftSavePanel key={scope} selection={{expectedOwnerId:'1',postingId:scope,positionId:'position',answers:[],files:[],profile:[]}} materials={[]}/>);window.unmount=()=>root.unmount();window.renderScope('first');`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'test-api',setup(b){b.onResolve({filter:/^@\/features\/personal-api$/},()=>({path:'api',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export async function personalRequest(path,signal){const response=await fetch(path,{signal});return response.json();}`}));}}]});
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();let calls=0;
    await page.route('**/*',route=>{const path=new URL(route.request().url()).pathname;if(path==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});if(path==='/automation-drafts'){calls++;return route.fulfill({json:[]});}return route.abort();});
    await page.goto('https://jobis.example.test/');await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.waitForFunction(()=>typeof window.renderScope==='function');await page.waitForTimeout(100);
    for(let i=0;i<3;i++){await page.evaluate(()=>window.renderScope('first'));await page.waitForTimeout(40);}
    assert.equal(calls,1,'same-scope renders must not start another loop');
    await page.evaluate(()=>window.renderScope('second'));await page.waitForTimeout(100);
    assert.equal(calls,2,'new scope starts exactly one new query');
    await page.waitForTimeout(2200);
    assert.equal(calls,3,'previous scope must stop polling');
    await page.evaluate(()=>window.unmount());const before=calls;
    await page.waitForTimeout(2200);assert.equal(calls,before,'unmounted component must stop polling');
  }finally{await browser.close();}
});
