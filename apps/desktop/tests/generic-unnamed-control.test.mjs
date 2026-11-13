import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';

test('의미 없는 native 아이콘은 모델 후보에서 제외하고 빈 이름 클릭은 실행권 전에 거절한다',async()=>{
  const server=createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(`
    <button id="remove" onclick="window.removed=true"><svg><path d="M0 5 H10"/></svg></button>
    <button aria-label="Add education">+</button><button title="Open details"><svg></svg></button>
    <input id="unknown" onclick="window.unknownClicked=true"><label>Name<input></label>`);});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true}),page=await browser.newPage();
  const origin='http://127.0.0.1:'+server.address().port;
  const context={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  let authorized=0,started=0,snapshot;
  try{
    await page.goto(origin);snapshot=await captureGenericActionPage(page,context);
    assert.equal(snapshot.observation.elements.filter(e=>e.tag==='button'&&!e.name.trim()).length,0);
    assert.deepEqual(snapshot.observation.elements.filter(e=>e.tag==='button').map(e=>e.name),['Add education','Open details']);
    const unknown=snapshot.observation.elements.find(e=>e.tag==='input'&&!e.name.trim());assert.ok(unknown);
    await assert.rejects(executeGenericAction({page,snapshot,action:{action:'click',element_ref:unknown.ref},
      checkAction:async()=>{authorized++;throw Error('UNEXPECTED_AUTH');},
      journal:{begin:async()=>{started++;},complete:async()=>{}}}),/PC_GENERIC_CONTROL_INTENT_UNKNOWN/);
    assert.equal(authorized,0);assert.equal(started,0);
    assert.deepEqual(await page.evaluate(()=>({removed:!!window.removed,unknownClicked:!!window.unknownClicked})),{removed:false,unknownClicked:false});
  }finally{await snapshot?.close();await browser.close();await new Promise(r=>server.close(r));}
});
