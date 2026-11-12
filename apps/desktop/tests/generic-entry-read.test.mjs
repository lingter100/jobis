import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericActionPolicy} from '../src/generic-action-policy.mjs';

test('입력 전 별도 공개 API GET만 읽고 인증·쓰기·입력 후 외부 조회는 보내지 않는다',async()=>{
  const received=[];
  const api=createServer((req,res)=>{received.push(req.method+' '+req.url);res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','prefix,authorization,x-requested-with,custom-secret');res.end('{"ready":true}');});
  const site=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<main>Public posting</main>');});
  await Promise.all([new Promise(r=>api.listen(0,'127.0.0.1',r)),new Promise(r=>site.listen(0,'127.0.0.1',r))]);
  const origin='http://127.0.0.1:'+site.address().port,apiOrigin='http://127.0.0.1:'+api.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const context=await browser.newContext(),page=await context.newPage();let entry=true,policy;
  try{
    await page.goto(origin);
    policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      allowEntryNavigation:()=>entry,assertCurrent:async()=>{},authorize:async()=>{throw Error('NO_ACTION');}});
    const fetch=async(path,options={})=>page.evaluate(async({url,options})=>{try{return await (await window.fetch(url,options)).json();}catch{return null;}},{url:apiOrigin+path,options});
    assert.deepEqual(await fetch('/public'),{ready:true});
    assert.deepEqual(await fetch('/public-prefix',{headers:{prefix:new URL(origin).hostname}}),{ready:true});
    assert.equal(await fetch('/wrong-prefix',{headers:{prefix:'unrelated.example'}}),null);
    assert.equal(await fetch('/unknown-header',{headers:{'custom-secret':'synthetic'}}),null);
    assert.equal(await fetch('/write',{method:'POST',body:'private'}),null);
    assert.equal(await fetch('/private',{headers:{Authorization:'Bearer synthetic-secret'}}),null);
    assert.equal(await fetch('/submit'),null);
    await context.addCookies([{name:'synthetic',value:'private',domain:'127.0.0.1',path:'/'}]);
    assert.equal(await fetch('/cookie',{credentials:'include'}),null);await context.clearCookies();
    entry=false;assert.equal(await fetch('/after-input'),null);
    assert.deepEqual(received.filter(row=>!row.startsWith('OPTIONS ')),['GET /public','GET /public-prefix']);
  }finally{await policy?.close();await browser.close();await Promise.all([new Promise(r=>api.close(r)),new Promise(r=>site.close(r))]);}
});
