import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {createGenericActionPolicy} from '../src/generic-action-policy.mjs';

test('승인한 페이지의 외부 자산만 읽고 외부 API·문서·쓰기·제출은 차단한다',async()=>{
  const received=[];
  const assets=createServer((req,res)=>{
    received.push([req.method,req.url]);
    if(req.url==='/lazy.js'){res.setHeader('Content-Type','text/javascript');res.end('window.publicAssetLoaded=true');}
    else if(req.url==='/style.css'){res.setHeader('Content-Type','text/css');res.end('body{color:rgb(1,2,3)}');}
    else {res.setHeader('Access-Control-Allow-Origin','*');res.end('{}');}
  });
  const site=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body>Approved form</body>');});
  await Promise.all([new Promise(r=>assets.listen(0,'127.0.0.1',r)),new Promise(r=>site.listen(0,'127.0.0.1',r))]);
  const assetOrigin=`http://127.0.0.1:${assets.address().port}`,origin=`http://127.0.0.1:${site.address().port}`;
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();await page.goto(origin);
    const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      authorize:async()=>{throw Error('No writes authorized');},assertCurrent:async()=>{}});
    const result=await page.evaluate(async base=>{
      const load=(tag,path)=>new Promise(resolve=>{const node=document.createElement(tag);node.onload=()=>resolve(true);node.onerror=()=>resolve(false);
        if(tag==='link'){node.rel='stylesheet';node.href=base+path;}else node.src=base+path;document.head.append(node);});
      const loaded=await Promise.all([load('script','/lazy.js'),load('link','/style.css')]);
      const api=await fetch(base+'/api').then(()=>true,()=>false),write=await fetch(base+'/draft',{method:'POST',body:'{}'}).then(()=>true,()=>false);
      const final=await load('script','/submit'),frame=await load('iframe','/form');
      return {loaded,api,write,final,frame,executed:window.publicAssetLoaded===true};
    },assetOrigin);
    assert.deepEqual({...result,frame:undefined},{loaded:[true,true],api:false,write:false,final:false,frame:undefined,executed:true});
    // Chromium may signal iframe load even for a blocked navigation; server receipt is decisive.
    assert.deepEqual(received.sort(),[['GET','/lazy.js'],['GET','/style.css']]);
    assert.equal(page.url(),origin+'/');await policy.close();
  }finally{await browser?.close();await Promise.all([new Promise(r=>site.close(r)),new Promise(r=>assets.close(r))]);}
});
