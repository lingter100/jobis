import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('입력 전 확인된 새 창 진입만 외부 요청 차단과 분리하며 외부 전송은 모두 막는다',async t=>{
 const seen=[];
 const remote=createServer((req,res)=>{seen.push(req.url);res.end('unexpected');});
 await new Promise(r=>remote.listen(0,'127.0.0.1',r));
 const external='http://127.0.0.1:'+remote.address().port;
 const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(req.url==='/form'?'<p>로그인 페이지</p>':'<button id="open">지원하기</button>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{
  for(const scenario of [
   {name:'외부 전송 차단을 유지하면서 GET 진입 확인',path:'/event',popup:true,entry:true,success:true},
   {name:'빈 하위 프레임의 부수 스크립트도 전송 없이 분리',path:'/widget.js',popup:true,entry:true,success:true,frame:true},
   {name:'문서 이동을 확인하지 못하면 성공으로 세지 않음',path:'/event',popup:false,entry:true,success:false},
   {name:'최종 제출 요청 차단은 성공 처리하지 않음',path:'/submit',popup:true,entry:true,success:false},
   {name:'입력 이후 외부 요청 차단은 실패 유지',path:'/event',popup:false,entry:false,success:false},
  ])await t.test(scenario.name,async()=>{
   const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
   await page.goto(origin);
   await page.locator('#open').evaluate((el,{external,scenario})=>el.onclick=()=>{
    if(scenario.frame){const iframe=document.createElement('iframe');document.body.append(iframe);
     const script=iframe.contentDocument.createElement('script');script.src=external+scenario.path;iframe.contentDocument.body.append(script);}
    else fetch(external+scenario.path,{method:'POST',body:'blocked',mode:'no-cors'}).catch(()=>{});
    if(scenario.popup)window.open('/form','_blank');
   },{external,scenario});
   const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
    allowEntryNavigation:()=>scenario.entry,assertCurrent:async()=>{},
    authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+10000).toISOString(),requests:[]})});
   const lease=await policy.checkAction({operation:'click'});
   try{await lease.consume();await page.locator('#open').click();
    if(scenario.success){const receipt=await lease.verify();assert.equal(receipt.writeRequests,0);
     assert.equal(receipt.entryNavigation.blockedExternalRequests,1);assert.equal(page.url(),origin+'/form');}
    else await assert.rejects(()=>lease.verify(),/PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED/);
    assert.equal(seen.length,0);
   }finally{await lease.close();await policy.close();await context.close();}
  });
 }finally{await browser.close();await Promise.all([server,remote].map(s=>new Promise(r=>s.close(r))));}
});
