import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';

// 새 창 알림(page 이벤트)은 첫 문서 응답이 와야 온다. 윈스 "지원하기 (새 창)"은 응답이 약 10초 걸려
// 2초만 기다리던 진입 처리가 새 창을 놓치고, 늦게 온 창을 정책이 닫았다(2026-11-13 단계 시험).
test('응답이 늦은 입력 전 새 창도 닫지 않고 작업 창으로 넘긴다',async()=>{
  const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');
    if(req.url==='/form')setTimeout(()=>res.end('<label>이름<input></label>'),4000);
    else res.end(`<button type="button" id="open" onclick="window.open('/form','_blank')">지원하기 (새 창)</button>`);
  });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
    await page.goto(origin+'/');
    const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      allowEntryNavigation:()=>true,assertCurrent:async()=>{},
      authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]})});
    const lease=await policy.checkAction({operation:'click'});
    try{
      await lease.consume();await page.locator('#open').click();
      const result=await lease.verify();
      assert.equal(result.entryNavigation?.popupOpened,true);
      const popup=policy.takePopup();
      assert.ok(popup&&!popup.isClosed());
      assert.equal(popup.url(),origin+'/form');
      assert.equal(await popup.locator('input').count(),1);
      assert.equal(page.url(),origin+'/');
    }finally{await lease.close();await policy.close();await context.close();}
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
