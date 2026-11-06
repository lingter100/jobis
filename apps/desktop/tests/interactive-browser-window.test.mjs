import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createInteractiveBrowserPage,interactiveBrowserOptions,interactiveWindowForPage} from '../src/interactive-browser-window.mjs';

test('직접 창을 제공하지 않는 플랫폼은 기존 headless 방식과 지원 불가 상태를 유지한다',async()=>{
  assert.deepEqual(interactiveBrowserOptions('linux'),{headless:true,contextOptions:{}});
  const page={},result=await createInteractiveBrowserPage({}, {newPage:async()=>page},{platform:'linux'});
  assert.equal(result.page,page);assert.equal(result.interactiveWindow,null);
});

test('같은 Windows 브라우저를 숨김·입력불가 상태에서 직접 수정으로 전환하고 값·파일을 그대로 이어간다',
  {skip:process.platform!=='win32'},async()=>{
    const options=interactiveBrowserOptions(),browser=await chromium.launch({headless:options.headless,
      executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
    let window;
    try{
      const context=await browser.newContext(options.contextOptions),surface=await createInteractiveBrowserPage(browser,context),page=surface.page;
      window=surface.interactiveWindow;assert.equal(window,interactiveWindowForPage(page));
      assert.deepEqual(await window.status(),{supported:true,state:'background'});
      await page.setContent('<title>Jobis 합성 창 시험</title><label>자료<input id="text"></label><input id="file" type="file"><button onclick="document.querySelector(\'#text\').value+=\'!\'">연결 시험</button>');
      await page.locator('#text').fill('AI 시작');await page.locator('#file').setInputFiles({name:'synthetic.txt',mimeType:'text/plain',buffer:Buffer.from('unchanged synthetic bytes')});
      await page.getByRole('button',{name:'연결 시험',exact:true}).click();assert.equal(await page.locator('#text').inputValue(),'AI 시작!');
      assert.equal((await window.status()).state,'background');
      await window.show();assert.equal((await window.status()).state,'visible');await page.locator('#text').fill('사용자 수정');
      // 실제 사용자는 Jobis의 이어가기 버튼을 누른다. 별도 로컬 제어창으로 이 포커스 이동을 재현한다.
      const controlCdp=await browser.newBrowserCDPSession(),ids=await controlCdp.send('Target.getBrowserContexts');
      const controlPending=context.waitForEvent('page');await controlCdp.send('Target.createTarget',{url:'about:blank',browserContextId:ids.browserContextIds[0],newWindow:true,background:false,focus:true});
      const controlPage=await controlPending;await controlPage.setContent('<title>Jobis 합성 제어창</title>이어가기');await controlPage.bringToFront();
      await window.hide();assert.equal((await window.status()).state,'background');
      await page.getByRole('button',{name:'연결 시험',exact:true}).click();assert.equal(await page.locator('#text').inputValue(),'사용자 수정!');
      assert.equal(context.pages()[0],page);assert.equal(await page.locator('#file').evaluate(async e=>e.files[0].text()),'unchanged synthetic bytes');
      assert.equal((await window.status()).state,'background');
      await page.close();assert.equal((await window.status()).state,'closed');assert.equal(interactiveWindowForPage(page),null);
      await assert.rejects(window.show(),/PC_INTERACTION_WINDOW_CLOSED/);
    }finally{await window?.close();await browser.close();}
  });

test('여러 문맥이 있는 브라우저의 창은 찾아서 제어하지 않는다',async()=>{
  const context={pages:()=>[]};await assert.rejects(createInteractiveBrowserPage({contexts:()=>[context,{}]},context,{platform:'win32'}),/PC_INTERACTION_CONTEXT_NOT_ISOLATED/);
});
