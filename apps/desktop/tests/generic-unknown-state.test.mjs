import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { modelElements,normalizeModelObservation } from '../src/generic-action-observation.mjs';
import { inspectGenericCompletion } from '../src/generic-action-completion.mjs';

test('미확인 선택값과 숨겨진 다단계 양식에서도 현재 입력칸과 파일 label을 보존한다',async()=>{
  let writes=0,browser;
  const server=createServer((request,response)=>{
    if(request.method!=='GET')writes++;
    response.setHeader('Content-Type','text/html; charset=utf-8');
    response.end(`<div role="checkbox" aria-label="Mixed" aria-checked="mixed" aria-required="true">Mixed</div>
      <div role="radio" aria-label="Unknown" aria-required="true">Unknown</div>
      <div role="checkbox" aria-label="Unchecked" aria-checked="false">Unchecked</div>
      <div role="checkbox" aria-label="Checked" aria-checked="true">Checked</div>
      <label>Name<input value="Preserved original"></label>
      <section hidden>${'<input value="not on the current step">'.repeat(600)}</section>
      <label for="proof">Proof</label><input id="proof" type="file" style="display:none">`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
    const page=await browser.newPage();await page.goto(origin);
    const snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}});
    try{
      const observations=modelElements(snapshot.observation);
      assert.equal(observations.length,6);
      assert.equal(observations.filter(row=>row.type==='file').length,1);
      const model=normalizeModelObservation({goal:'Use approved materials',elements:observations});
      const byName=Object.fromEntries(model.elements.map(row=>[row.name,row]));
      for(const name of ['Mixed','Unknown']){
        assert.equal(byName[name].value_present,null);assert.equal(byName[name].checked,null);
      }
      assert.equal(byName.Unchecked.value_present,false);assert.equal(byName.Checked.value_present,true);
      const completion=await inspectGenericCompletion({snapshot});
      assert.equal(completion.blocked,true);
      assert.deepEqual(completion.missingRequired.map(row=>row.label),['Mixed','Unknown']);
      assert.equal(await page.getByLabel('Name',{exact:true}).inputValue(),'Preserved original');assert.equal(writes,0);
    }finally{await snapshot.close();}
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
