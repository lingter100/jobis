import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {prepareGenericPointerTarget} from '../src/generic-action-executor.mjs';

test('고정 하단 바 아래 제어는 중앙으로 이동하고 실제 클릭은 실행하지 않는다',{timeout:15000},async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:800,height:600}});
    await page.setContent('<div style="height:950px"></div><input aria-label="Admission date" onclick="window.clicks=(window.clicks??0)+1"><div style="height:1200px"></div><footer style="position:fixed;bottom:0;left:0;right:0;height:100px;background:white">Save draft</footer>');
    const handle=await page.getByRole('textbox',{name:'Admission date'}).elementHandle();
    await handle.evaluate(e=>e.scrollIntoView({block:'end'}));
    assert.equal(await handle.evaluate(e=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+10,r.y+10).tagName;}),'FOOTER');
    await prepareGenericPointerTarget({handle});
    assert.equal(await page.evaluate(()=>window.clicks??0),0);
    await handle.click();assert.equal(await page.evaluate(()=>window.clicks),1);
    await page.evaluate(()=>{const modal=document.createElement('div');modal.id='modal';modal.style='position:fixed;inset:0;background:white;z-index:100';document.body.append(modal);});
    await assert.rejects(prepareGenericPointerTarget({handle}),/PC_GENERIC_TARGET_OCCLUDED/);
    assert.equal(await page.evaluate(()=>window.clicks),1);
  }finally{await browser.close();}
});
