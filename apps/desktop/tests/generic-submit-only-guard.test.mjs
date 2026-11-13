import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericActionPolicy,genericPlanDigest,genericSubmitOnlyGuard} from '../src/generic-action-policy.mjs';

// ADR-0166: 기본은 "제출만 막기". 값을 넣는 동안 페이지가 스스로 보내는 쓰기는 내보내고,
// 누르기가 일으킨 쓰기와 되돌릴 수 없는 주소는 계속 막는다. strict로 실행하면 이전처럼 모두 막는다.
test('요청 검사 범위: 기본은 제출만 막고 strict는 허가 없는 쓰기를 모두 막는다',async t=>{
 const seen=[];
 const server=createServer((req,res)=>{
  if(req.method==='POST'){seen.push(req.url);res.end('{}');return;}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<input id="name"><button id="save">임시저장</button>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const previous=process.env.JOBIS_REQUEST_GUARD;
 try{
  for(const scenario of [
   {name:'기본: 입력 중 페이지가 보낸 저장 요청은 나간다',guard:undefined,operation:'fill',path:'/autosave',sent:1},
   {name:'기본: 누르기가 일으킨 허가 없는 쓰기는 막는다',guard:undefined,operation:'click',path:'/save',sent:0},
   {name:'기본: 되돌릴 수 없는 주소는 입력 중에도 막는다',guard:undefined,operation:'fill',path:'/apply/submit',sent:0},
   {name:'strict: 입력 중 페이지가 보낸 저장 요청도 막는다',guard:'strict',operation:'fill',path:'/autosave',sent:0},
  ])await t.test(scenario.name,async()=>{
   if(scenario.guard===undefined)delete process.env.JOBIS_REQUEST_GUARD;else process.env.JOBIS_REQUEST_GUARD=scenario.guard;
   assert.equal(genericSubmitOnlyGuard(),scenario.guard!=='strict');
   seen.length=0;
   const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
   await page.goto(origin);
   const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
    allowEntryNavigation:()=>false,assertCurrent:async()=>{},
    authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+10000).toISOString(),requests:[]})});
   const lease=await policy.checkAction({operation:scenario.operation});
   try{
    await lease.consume();
    // 페이지가 스스로 보내는 요청을 흉내 낸다. 결과(성공·차단)를 기다렸다가 서버에 도착했는지 본다.
    await page.evaluate(path=>fetch(path,{method:'POST',body:'{"draft":true}',headers:{'Content-Type':'application/json'}}).then(()=>true,()=>false),scenario.path);
    assert.equal(seen.length,scenario.sent);
   }finally{await lease.close();await policy.close();await context.close();}
  });
 }finally{
  if(previous===undefined)delete process.env.JOBIS_REQUEST_GUARD;else process.env.JOBIS_REQUEST_GUARD=previous;
  await browser.close();await new Promise(r=>server.close(r));
 }
});
