import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {createGenericActionPolicy} from '../src/generic-action-policy.mjs';

test('업로드 응답 전달 뒤 인증된 파일 표시 GET이 동일 브라우저에서 완료된다',{timeout:30000},async()=>{
 const seen=[],blocked=[];let origin,apiOrigin;
 const api=createServer((req,res)=>{
  seen.push(req.method+' '+req.url);res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Access-Control-Allow-Headers','authorization');
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
  res.setHeader('content-type','application/json');res.end(JSON.stringify({url:origin+'/photo.png'}));
 });
 const server=createServer((req,res)=>{
  seen.push(req.method+' '+req.url);
  if(req.method==='POST'){req.resume();req.on('end',()=>{res.setHeader('content-type','application/json');res.end('{"fileUid":"synthetic"}');});return;}
  res.setHeader('content-type','text/html');res.end('<button>Upload</button>');
 });
 const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+s.address().port)));
 origin=await listen(server);apiOrigin=await listen(api);
 const browser=await chromium.launch({headless:true});let policy;
 try{
  const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();await page.goto(origin);
  await page.route(origin+'/upload',async route=>{const response=await route.fetch({maxRedirects:0});const body=await response.body();await route.fulfill({response,body});});
  for(const replace of [false,true]){
   if(replace)await policy.close();
   policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,readOrigins:[apiOrigin],allowLoopbackForTest:true,
    assertCurrent:async()=>{},authorize:async()=>{throw Error('No synthetic write grant');}});
   const result=await page.evaluate(async({origin,apiOrigin})=>{
    try{const uploaded=await fetch(origin+'/upload',{method:'POST',body:'synthetic',signal:AbortSignal.timeout(5000)}).then(r=>r.json());
     const read=await fetch(apiOrigin+'/presigned?fileUid='+uploaded.fileUid,{headers:{Authorization:'Bearer synthetic'},signal:AbortSignal.timeout(5000)}).then(r=>r.json());
     return{ok:typeof read.url==='string'};}catch(e){return{ok:false,error:e.name};}
   },{origin,apiOrigin});
   blocked.push(...policy.blocked);assert.deepEqual(result,{ok:true},JSON.stringify({replace,result,seen,blocked}));
  }
  assert.equal(seen.filter(x=>x==='POST /upload').length,2);
  assert.equal(seen.filter(x=>x.startsWith('GET /presigned')).length,2);
 }finally{await policy?.close();await browser.close();await Promise.all([server,api].map(s=>new Promise(resolve=>s.close(resolve))));}
});

test('복구용 파일 읽기는 허용한 URL·GET만 사용하고 범위를 즉시 회수한다',{timeout:15000},async()=>{
 let origin,allowed=false;const requests=[];
 const api=createServer((req,res)=>{requests.push(req.method+' '+req.url);res.setHeader('Access-Control-Allow-Origin',origin);res.end('file');});
 const web=createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<p>synthetic</p>');});
 const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+s.address().port)));
 origin=await listen(web);const fileOrigin=await listen(api),exact=fileOrigin+'/approved';
 const browser=await chromium.launch({headless:true});let policy;
 try{
  const context=await browser.newContext(),page=await context.newPage();await page.goto(origin);
  policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
   assertCurrent:async()=>{},allowProtocolRead:r=>allowed&&r.url()===exact&&r.method()==='GET',authorize:async()=>{throw Error('No write grant');}});
  const fetchFile=(url,method='GET')=>page.evaluate(async({url,method})=>{try{return(await fetch(url,{method,credentials:'omit'})).ok;}catch{return false;}},{url,method});
  allowed=true;assert.equal(await fetchFile(exact),true);
  assert.equal(await fetchFile(fileOrigin+'/other'),false);assert.equal(await fetchFile(exact,'POST'),false);
  allowed=false;assert.equal(await fetchFile(exact),false);assert.deepEqual(requests,['GET /approved']);
 }finally{await policy?.close();await browser.close();await Promise.all([web,api].map(s=>new Promise(resolve=>s.close(resolve))));}
});
