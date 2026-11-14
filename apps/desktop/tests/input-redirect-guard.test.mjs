import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {installRedirectGuard} from '../../../services/runner/src/redirect-guard.ts';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('초기 입력 창과 범용 입력의 redirect 검사를 함께 유지한다', {timeout:30000}, async()=>{
  const received=[];
  const server=createServer((request,response)=>{
    received.push(request.url);response.setHeader('Content-Type','text/html');
    if(request.url==='/read'){response.writeHead(302,{Location:'/saved'});response.end();return;}
    if(request.url==='/leak'){response.writeHead(307,{Location:'https://unapproved.invalid/leak'});response.end();return;}
    response.end('synthetic');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.JOBIS_TEST_BROWSER?{executablePath:process.env.JOBIS_TEST_BROWSER}:{})});
  let policy,guard;
  try{
    const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
    guard=await installRedirectGuard(context,page,async value=>{
      if(new URL(value).origin!==origin)throw Error('PC_INPUT_ORIGIN_CHANGED');
    });
    await context.route('**/*',async route=>{await guard.ensureFrame(route.request().frame());await route.continue();});
    // openSurface 초기 문서와 같은 순서: 첫 이동 전에 guard를 설치한다.
    await page.goto(origin+'/read');assert.equal(page.url(),origin+'/saved');
    policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      authorize:async()=>{throw Error('Unexpected write');},assertCurrent:async()=>{}});
    assert.equal(await page.evaluate(async()=> (await fetch('/read')).text()),'synthetic');
    assert.equal(await page.evaluate(async()=>{try{await fetch('/leak');return false;}catch{return true;}}),true);
    assert.equal(received.filter(value=>value==='/saved').length,2);
    assert.equal(received.filter(value=>value==='/leak').length,1);
  }finally{await policy?.close();guard?.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('범용 입력의 직접 URL 새 창을 실제 문서까지 기다리고 첫 302를 검사한다',{timeout:30000},async()=>{
  const received=[];
  const server=createServer((req,res)=>{
    received.push(req.method+' '+req.url);res.setHeader('Content-Type','text/html');
    if(req.url==='/jump'){res.writeHead(302,{Location:'/saved'});return res.end();}
    res.end('<p>synthetic</p>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.JOBIS_TEST_BROWSER?{executablePath:process.env.JOBIS_TEST_BROWSER}:{})});
  let policy,guard;
  try{
    const context=await browser.newContext(),page=await context.newPage();
    guard=await installRedirectGuard(context,page,async value=>{assert.equal(new URL(value).origin,origin);});
    await context.route('**/*',async route=>{try{await guard.continueRequest(route);}catch{await route.abort().catch(()=>{});}});
    await page.goto(origin+'/main');
    policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      allowEntryNavigation:()=>true,assertCurrent:async()=>{},
      authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+60000).toISOString(),requests:[]})});
    for(const path of ['/safe','/jump']){
      const lease=await policy.checkAction({operation:'click'});
      try{
        await lease.consume();await page.evaluate(value=>{window.open(value);},path);
        const result=await lease.verify(),opened=policy.takePopup();
        assert.equal(result.entryNavigation.popupOpened,true);
        assert.equal(opened.url(),origin+(path==='/jump'?'/saved':path));
        assert.equal(await opened.locator('body').innerText(),'synthetic');
        assert.equal(await opened.opener(),page);
        assert.equal(received.filter(value=>value==='GET '+path).length,1);
        await opened.close();
      }finally{await lease.close();}
    }
  }finally{await policy?.close();guard?.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('로그인 대기의 보호는 유지하고 보존 창의 사람 인계 뒤 쓰기와 자동 입력 재개를 구분한다',{timeout:30000},async()=>{
  const received=[];
  const server=createServer((req,res)=>{
    received.push(req.method+' '+req.url);req.resume();res.setHeader('Content-Type','text/html');
    if(req.url==='/save'){res.writeHead(307,{Location:'/saved'});return res.end();}
    res.end('synthetic');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.JOBIS_TEST_BROWSER?{executablePath:process.env.JOBIS_TEST_BROWSER}:{})});
  let policy,guard;
  try{
    const context=await browser.newContext(),page=await context.newPage();
    guard=await installRedirectGuard(context,page,async value=>{assert.equal(new URL(value).origin,origin);});
    await page.goto(origin+'/main');
    const options={context,page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{},
      authorize:async()=>{throw Error('Unexpected automatic write');}};
    policy=await createGenericActionPolicy(options);
    await policy.release();await context.route('**/*',route=>route.continue());
    const save=()=>page.evaluate(async()=>{try{await fetch('/save',{method:'POST',body:'synthetic'});return true;}catch{return false;}});
    assert.equal(await save(),false,'로그인 대기에서는 승인 없는 POST 재전송 차단');
    assert.equal(received.filter(value=>value==='POST /saved').length,0);
    await guard.release();
    assert.equal(await save(),true,'보존 창은 사람이 직접 저장 가능');
    assert.equal(received.filter(value=>value==='POST /saved').length,1);
    policy=await createGenericActionPolicy(options);
    await policy.release();await context.route('**/*',route=>route.continue());
    assert.equal(await save(),false,'자동 입력 재개가 공통 보호를 다시 설치');
    assert.equal(received.filter(value=>value==='POST /saved').length,1);
  }finally{await policy?.close();guard?.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});
