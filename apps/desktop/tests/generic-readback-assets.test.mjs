import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { genericReadbackExpectation,verifyGenericReadback } from '../src/generic-action-readback.mjs';
import { genericHash } from '../src/generic-action-policy.mjs';

test('새 연결의 CDN 지연 양식은 읽고 외부 API·쓰기 요청은 허용하지 않는다',async()=>{
  let scripts=0,api=0,writes=0,lazy=false,assetOrigin;
  const field='<label>Name<input value="Approved original"></label>';
  const assets=createServer((request,response)=>{if(request.url==='/surface.js'){scripts++;response.setHeader('Content-Type','text/javascript');
      response.end(`document.body.insertAdjacentHTML('beforeend',${JSON.stringify(field)});fetch('${assetOrigin}/api').catch(()=>{});fetch('${assetOrigin}/write',{method:'POST',body:'no'}).catch(()=>{});`);
    }else{if(request.method==='POST')writes++;else api++;response.end('{}');}});
  await new Promise(resolve=>assets.listen(0,'127.0.0.1',resolve));assetOrigin='http://127.0.0.1:'+assets.address().port;
  const forms=createServer((_request,response)=>{response.setHeader('Content-Type','text/html;charset=utf-8');response.end(lazy?`<body><script defer src="${assetOrigin}/surface.js"></script></body>`:field);});
  await new Promise(resolve=>forms.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+forms.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const original=await browser.newContext(),page=await original.newPage();
  const context={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  try{await page.goto(origin);const snapshot=await captureGenericActionPage(page,context),element=snapshot.observation.elements[0];
    const expected=await genericReadbackExpectation(snapshot,{verified:true,operationId:genericHash('op'),elementRef:element.ref},
      {materialRef:'name',kind:'profile',sha256:genericHash('Approved original')});await snapshot.close();lazy=true;
    const result=await verifyGenericReadback({sourcePage:page,expectations:[expected],context,openReadback:async()=>{
      const fresh=await browser.newContext();return {page:await fresh.newPage(),close:()=>fresh.close(),audit:()=>({readOnly:true,allowedWriteRequests:0})};}});
    assert.equal(result.fields[0].status,'exact_match');assert.equal(result.status,'partial');assert.equal(scripts,1);assert.equal(api,0);assert.equal(writes,0);
  }finally{await browser.close();await new Promise(resolve=>forms.close(resolve));await new Promise(resolve=>assets.close(resolve));}
});
