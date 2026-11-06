import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

async function checkPolling(replayWithoutCleanup=false,orphanedRoot=false,sharedOwners=false){
  const web=fileURLToPath(new URL('../..',import.meta.url));
  const react=require.resolve('react',{paths:[web]});
  const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{DraftSavePanel}from'./src/features/auto-apply/components/DraftSavePanel';let root=createRoot(document.getElementById('root'));const panel=(scope,owner='1',pollingKey='auto-apply')=><DraftSavePanel key={owner+scope} pollingKey={pollingKey} selection={{expectedOwnerId:owner,postingId:scope,positionId:'position',answers:[],files:[],profile:[]}} materials={[]}/>;window.renderScope=(scope,owner)=>root.render(panel(scope,owner));window.attachSecondary=()=>{const host=document.createElement('div');document.body.append(host);const secondary=createRoot(host);secondary.render(panel('first','1','secondary'));window.closeSecondary=()=>secondary.unmount();};window.orphanRoot=()=>{document.getElementById('root').remove();const host=document.createElement('div');host.id='root';document.body.append(host);root=createRoot(host);window.renderScope('first');};window.unmount=()=>root.unmount();window.renderScope('first');`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'test-api',setup(b){b.onResolve({filter:/^@\/features\/personal-api$/},()=>({path:'api',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export async function personalRequest(path,signal){const response=await fetch(path,{signal});return response.json();}`}));if(replayWithoutCleanup){
    // 실제 패키지에서 관찰한 '새 effect 생성 / 이전 cleanup 0' 경계만 재현한다.
    // React 버그를 단정하지 않으며 원래 컴포넌트·fetch·브라우저 타이머는 그대로 쓴다.
    b.onResolve({filter:/^react$/},args=>args.importer.endsWith('DraftSavePanel.tsx')?{path:'effect-replay',namespace:'replay'}:null);
    b.onLoad({filter:/.*/,namespace:'replay'},()=>({resolveDir:web,contents:`import {useEffect as actual,useState,useRef} from ${JSON.stringify(react)};export {useState,useRef};export function useEffect(create,deps){actual(()=>{let cleanup=create();window.reconnect=()=>{cleanup=create();};return()=>cleanup?.();},deps);}`}));
  }}}]});
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();let calls=0;
    await page.route('**/*',route=>{const path=new URL(route.request().url()).pathname;if(path==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});if(path==='/automation-drafts'){calls++;return route.fulfill({json:[]});}return route.abort();});
    await page.goto('https://jobis.example.test/');await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.waitForFunction(()=>typeof window.renderScope==='function');await page.waitForTimeout(100);
    for(let i=0;i<3;i++){await page.evaluate(()=>window.renderScope('first'));await page.waitForTimeout(40);}
    assert.equal(calls,1,'same-scope renders must not start another loop');
    if(sharedOwners){
      await page.evaluate(()=>window.attachSecondary());await page.waitForTimeout(100);assert.equal(calls,1,'same-owner panels share one request');
      await page.evaluate(()=>window.renderScope('first','2'));await page.waitForTimeout(100);assert.equal(calls,2,'owner change starts a fresh request, without using previous cache');
      await page.evaluate(()=>window.closeSecondary());await page.waitForTimeout(2200);assert.equal(calls,3,'old-owner cleanup must not stop the current-owner channel');
      await page.evaluate(()=>window.unmount());await page.waitForTimeout(2200);assert.equal(calls,3,'last current-owner subscriber ends polling');
      return;
    }
    if(replayWithoutCleanup){await page.evaluate(()=>window.reconnect());await page.waitForTimeout(100);assert.equal(calls,1);}
    if(orphanedRoot){await page.evaluate(()=>window.orphanRoot());await page.waitForTimeout(100);assert.equal(calls,1);}
    await page.evaluate(()=>window.renderScope('second'));await page.waitForTimeout(100);
    // 새 수명의 정상 cleanup이 마지막 구독을 닫고 새 scope 조회를 연다.
    const initial=2;
    assert.equal(calls,initial,'scope replacement must not duplicate the shared query');
    await page.waitForTimeout(2200);
    assert.equal(calls,initial+1,'previous scope must stop polling');
    await page.evaluate(()=>window.unmount());const before=calls;
    await page.waitForTimeout(2200);assert.equal(calls,before,'unmounted component must stop polling');
  }finally{await browser.close();}
}
test('자료 선택 재렌더와 범위 변경 뒤 초안 조회 타이머는 하나이고 종료하면 멈춘다',()=>checkPolling());
test('패키지에서 관찰된 cleanup 없는 effect 재연결도 이전 조회 수명을 종료한다',()=>checkPolling(true));
test('이전 React root가 정리 없이 남아도 새 패널은 문서의 이전 조회를 종료한다',()=>checkPolling(false,true));
test('같은 계정 패널은 조회를 공유하고 계정 교체 뒤 이전 cleanup은 새 조회를 건드리지 않는다',()=>checkPolling(false,false,true));
