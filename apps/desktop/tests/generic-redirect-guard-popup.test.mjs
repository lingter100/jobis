import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {chromium} from 'playwright';
import {createGenericRedirectGuard} from '../src/generic-redirect-guard.mjs';

const listen=handler=>new Promise(resolve=>{const server=http.createServer(handler);server.listen(0,'127.0.0.1',()=>resolve(server));});

test('작업 창이 연 새 창만 이동 검사에 넣고 다른 출처 이동은 그 창에서도 막는다',{timeout:20000},async()=>{
  const other=await listen((req,res)=>{res.end('other');});
  const otherOrigin=`http://localhost:${other.address().port}`;
  const site=await listen((req,res)=>{
    if(req.url==='/a'){res.writeHead(302,{location:'/b'});return res.end();}
    if(req.url==='/x'){res.writeHead(302,{location:otherOrigin+'/'});return res.end();}
    res.setHeader('content-type','text/html');res.end('<p>ok</p>');
  });
  const origin=`http://127.0.0.1:${site.address().port}`;
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext();const page=await context.newPage();await page.goto(origin+'/');
    const codes=[];
    const guard=await createGenericRedirectGuard({context,page,onBlocked:code=>codes.push(code),
      validateDestination:async value=>{if(new URL(value).origin!==origin)throw Error('PC_GENERIC_REDIRECT_DESTINATION_BLOCKED');}});
    const [popup]=await Promise.all([context.waitForEvent('page'),page.evaluate(()=>{window.open('about:blank','_blank');})]);
    await guard.ensureFrame(popup.mainFrame());
    await popup.goto(origin+'/a');
    assert.equal(new URL(popup.url()).pathname,'/b');
    await assert.rejects(popup.goto(origin+'/x'));
    assert.ok(codes.includes('PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'));
    const unrelated=await context.newPage();
    await assert.rejects(guard.ensureFrame(unrelated.mainFrame()),/PC_GENERIC_REDIRECT_FRAME_UNSUPPORTED/);
    // 원래 창의 guard가 닫혀도, 새 창이 자기 guard를 만들면 남은 세션 때문에 요청이 막히지 않는다.
    guard.close();
    const own=await createGenericRedirectGuard({context,page:popup,onBlocked:code=>codes.push(code),
      validateDestination:async value=>{if(new URL(value).origin!==origin)throw Error('PC_GENERIC_REDIRECT_DESTINATION_BLOCKED');}});
    const before=codes.length;
    await popup.goto(origin+'/a');
    assert.equal(new URL(popup.url()).pathname,'/b');
    assert.deepEqual(codes.slice(before),[]);
    // release는 닫은 뒤 세션도 해제한다. 사람이 로그인하는 동안 요청이 guard에 막히지 않는다.
    await own.release();
    await popup.goto(origin+'/x');
    assert.equal(new URL(popup.url()).origin,otherOrigin);
    assert.deepEqual(codes.slice(before),[]);
  }finally{await browser.close();other.close();site.close();}
});
