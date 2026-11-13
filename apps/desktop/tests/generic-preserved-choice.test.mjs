import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {genericPreservedChoiceObservation} from '../src/generic-preserved-choice.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';

test('기존 선택을 먼저 대조하고 다른 행·빈 그룹·애매한 ARIA 제어는 임의로 제거하지 않는다',async()=>{
  const browser=await chromium.launch({headless:true});let snapshot;
  try{
    const page=await browser.newPage();await page.route('**/*',r=>r.fulfill({body:`
      <form><label>A<input type="radio" name="level" checked></label><label>B<input type="radio" name="level"></label></form>
      <form><label>C<input type="radio" name="level"></label><label>D<input type="radio" name="level"></label></form>
      <div role="radiogroup"><button role="radio" aria-checked="true">E</button><button role="radio" aria-checked="false">F</button></div>
      <button role="radio" aria-checked="false">G</button>
      <button role="radio" aria-checked="true">H</button><button role="radio" aria-checked="false">I</button><button role="radio" aria-checked="false">J</button>`,contentType:'text/html'}));
    await page.goto('http://127.0.0.1:18721/form');
    snapshot=await captureGenericActionPage(page,{allowedOrigin:'http://127.0.0.1:18721',allowLoopbackForTest:true,ownerId:'owner',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{}});
    for(const target of snapshot.targets.values())if(['H','I','J'].includes(target.meta.name))target.protocolBinding={name:target.meta.name==='J'?'second.status':'first.status'};
    const result=await genericPreservedChoiceObservation(snapshot,snapshot.observation);
    assert.deepEqual(result.elements.map(e=>e.name),['A','C','D','E','G','H','J']);
    assert.equal(snapshot.observation.elements.length,10);assert.equal(snapshot.targets.size,10);
    assert.equal(await page.locator('input:checked').count(),1);
  }finally{await snapshot?.close();await browser.close();}
});
