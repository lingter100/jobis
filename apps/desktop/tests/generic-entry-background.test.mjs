import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {inputAuthenticationRequired} from '../src/input-authentication.mjs';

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

test('인증 페이지 준비 POST는 전송하지 않고 확인된 진입만 로그인 창으로 인계한다',async t=>{
 const received=[];
 const server=createServer((req,res)=>{if(req.method==='POST'){received.push(req.url);res.end('{}');return;}
  res.setHeader('Content-Type','text/html');
  const url=new URL(req.url,'http://localhost');
  res.end(url.searchParams.has('start')?'<button type="button">open</button>':
   `<p>page</p><script>fetch(${JSON.stringify(url.searchParams.get('request')??'/notice')},{method:'POST',body:'blocked'}).catch(()=>{})</script>`);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{for(const scenario of [
  {name:'인증 GET 진입과 차단된 준비 요청',path:'/login',entry:true,popup:true,success:true},
  {name:'일반 양식의 쓰기 차단은 실패',path:'/form',entry:true,popup:true,success:false},
  {name:'인증 화면이어도 최종 제출 요청은 실패',path:'/login?request=/submit',entry:true,popup:true,success:false},
  {name:'문서 이동이 없으면 인계 성공으로 세지 않음',path:'/login',entry:true,popup:false,success:false},
  {name:'입력 후에는 인증 준비 예외가 없음',path:'/login',entry:false,popup:false,success:false},
 ])await t.test(scenario.name,async()=>{
  const context=await browser.newContext(),page=await context.newPage();await page.goto(origin+'/login?start=1');
  await page.getByRole('button',{name:'open',exact:true}).evaluate((button,scenario)=>button.onclick=()=>{
   if(scenario.popup)window.open(scenario.path,'_blank');
   else fetch('/notice',{method:'POST',body:'blocked'}).catch(()=>{});
  },scenario);
  const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
   allowEntryNavigation:()=>scenario.entry,entryAuthenticationRequired:()=>inputAuthenticationRequired(page,origin),
   assertCurrent:async()=>{},authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+10000).toISOString(),requests:[]})});
  const lease=await policy.checkAction({operation:'click'});
  try{await lease.consume();await page.getByRole('button',{name:'open',exact:true}).click();
   if(scenario.success){const receipt=await lease.verify();assert.equal(receipt.writeRequests,0);
    assert.equal(receipt.entryNavigation.blockedAuthenticationRequests,1);}
   else await assert.rejects(()=>lease.verify(),/PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED/);
   assert.equal(received.length,0);
  }finally{await lease.close();await policy.close();await context.close();}
 });}finally{await browser.close();await new Promise(r=>server.close(r));}
});
