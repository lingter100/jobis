import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');

test('승인 요청은 중앙 확인을 기다리며 계정 취소·최종 제한과 오류 코드를 유지한다',async()=>{
 const bundle=await build({entryPoints:[fileURLToPath(new URL('../../src/features/personal-api.ts',import.meta.url))],bundle:true,write:false,
  format:'iife',globalName:'api',define:{'process.env.NEXT_PUBLIC_API_BASE_URL':'"https://jobis.example.test"'}});
 const browser=await chromium.launch({headless:true});
 try{
  for(const scenario of [
   {name:'기본 조회 제한 유지',delay:20000,advance:15001,timeout:undefined,code:'REQUEST_TIMEOUT'},
   {name:'느린 중앙 오류 응답 보존',delay:40000,advance:40001,timeout:60000,code:'FORM_PROVIDER_UNAVAILABLE'},
   {name:'계정 취소 즉시 중단',delay:40000,advance:5001,timeout:60000,cancel:true,code:'AbortError'},
   {name:'승인 최종 제한과 무재시도',delay:70000,advance:60001,timeout:60000,code:'REQUEST_TIMEOUT'},
  ]){
   const page=await browser.newPage();await page.clock.install();await page.addScriptTag({content:bundle.outputFiles[0].text});
   await page.evaluate(s=>{
    window.calls=0;window.controller=new AbortController();
    window.fetch=async(url,options)=>{
     if(String(url).endsWith('/auth/csrf'))return new Response(JSON.stringify({token:'synthetic',headerName:'X-CSRF'}));
     window.calls++;
     return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>resolve(new Response(JSON.stringify({code:'FORM_PROVIDER_UNAVAILABLE',message:'시험 오류'}),{status:502})),s.delay);
      options.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('cancelled','AbortError'));},{once:true});
     });
    };
    window.result=null;
    api.personalRequest('/automation-input/jobs/synthetic/action-program',controller.signal,'POST',{id:'same-request'},s.timeout)
     .then(()=>window.result='unexpected-success',e=>window.result=e.code==='REQUEST_TIMEOUT'||typeof e.code==='string'?e.code:e.name);
    if(s.cancel)setTimeout(()=>controller.abort(),5000);
   },scenario);
   await page.clock.runFor(scenario.advance);
   assert.equal(await page.evaluate(()=>window.result),scenario.code,scenario.name);
   assert.equal(await page.evaluate(()=>window.calls),1,scenario.name+' 중복 요청 없음');
   await page.close();
  }
 }finally{await browser.close();}
});
