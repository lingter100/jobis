import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {captureGenericActionPage,describeGenericElement} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';

test('기간 계산 버튼은 승인 날짜를 덮어쓰는 후보에서 제외하고 직접 클릭도 거절한다',async()=>{
  const server=createServer((_req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end(`
    <fieldset><legend>Enrollment period</legend><input type="date" value="2020-03-02">
      <input id="end" type="date" value="2023-02-20"><button id="shortcut" onclick="document.querySelector('#end').value='2022-03-02'">2 years</button></fieldset>
    <div><span aria-hidden="true">재학기간</span><div><p>재학기간</p></div><div>
      <input placeholder="YYYY.MM"><input placeholder="YYYY.MM"><button>4 년</button></div></div>
    <div role="group"><h2>Contract dates</h2><input type="month"><button>6 months</button></div>
    <button id="normal">2 years</button><button>Next step</button>`);});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true}),page=await browser.newPage();
  const origin='http://127.0.0.1:'+server.address().port;
  const context={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  let authorized=0,started=0,snapshot;
  try{
    await page.goto(origin);snapshot=await captureGenericActionPage(page,context);
    assert.deepEqual(snapshot.observation.elements.filter(e=>e.tag==='button').map(e=>e.name),['2 years','Next step']);
    assert.equal(snapshot.observation.elements.filter(e=>e.tag==='input').length,5);
    assert.equal((await page.locator('#shortcut').evaluate(describeGenericElement)).valueShortcut,true);
    // 경계 시험: 이미 포착된 제어라도 실행 직전 기간 계산 메타데이터를 거절한다.
    const element=snapshot.observation.elements.find(e=>e.name==='2 years');
    const target=snapshot.targets.get(element.ref);await target.handle.dispose();
    target.handle=await page.locator('#shortcut').elementHandle();
    target.meta=await target.handle.evaluate(describeGenericElement);target.rawMeta=target.meta;
    await assert.rejects(executeGenericAction({page,snapshot,action:{action:'click',element_ref:element.ref},
      checkAction:async()=>{authorized++;throw Error('UNEXPECTED_AUTH');},
      journal:{begin:async()=>{started++;},complete:async()=>{}}}),/PC_GENERIC_TYPED_VALUE_REQUIRED/);
    assert.equal(authorized,0);assert.equal(started,0);assert.equal(await page.locator('#end').inputValue(),'2023-02-20');
  }finally{await snapshot?.close();await browser.close();await new Promise(r=>server.close(r));}
});
