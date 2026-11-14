import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {installRedirectGuard} from '../../../services/runner/src/redirect-guard.ts';
import {createGenericActionPolicy} from '../src/generic-action-policy.mjs';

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
