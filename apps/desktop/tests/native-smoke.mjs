// 실제 Windows 보호 API·브라우저 재시작 시험. 채용 사이트/사용자 세션은 사용하지 않는다.
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, chromium } from 'playwright';
import { ProtectedStore } from '../src/protected-store.mjs';
import { osCrypto } from '../src/os-crypto.ts';
import { build } from 'esbuild';
import { createRequire } from 'node:module';

const root=await mkdtemp(join(tmpdir(),'jobis-native-173-'));
const executablePath=resolve('browser/chromium-1248/chrome-win64/chrome.exe');
let electron, browser;
const isolated='--jobis-test-user-data='+join(root,'app-state');
const launchOptions=process.argv[2]?{executablePath:resolve(process.argv[2]),args:[isolated],timeout:60000}:{args:[resolve('.'),isolated],timeout:30000};
const crypto=osCrypto({
  encryptStringAsync:async text=>Buffer.from(await electron.evaluate(async({safeStorage},value)=>Array.from(await safeStorage.encryptStringAsync(value)),text)),
  decryptStringAsync:bytes=>electron.evaluate(({safeStorage},value)=>safeStorage.decryptStringAsync(Buffer.from(value)),Array.from(bytes)),
});
const store=new ProtectedStore(root,crypto);
try {
  electron=await _electron.launch(launchOptions);
  const win=await electron.firstWindow();
  await win.getByRole('button',{name:'이 PC 연결하기'}).waitFor({timeout:15000});
  assert.equal(await win.evaluate(()=>typeof window.require),'undefined');
  assert.equal(await electron.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.close();return !w.isDestroyed()&&!w.isVisible();}),true);
  assert.equal(await electron.evaluate(({safeStorage})=>safeStorage.isAsyncEncryptionAvailable()),true);
  browser=await chromium.launch({executablePath,headless:true});
  let context=await browser.newContext();
  await context.route('https://session.example.test/**',route=>route.fulfill({contentType:'text/html',body:'<title>합성 세션 시험</title>'}));
  const page=await context.newPage();await page.goto('https://session.example.test/');
  await context.addCookies([{name:'synthetic-session',value:'native-test-only',domain:'session.example.test',path:'/'}]);
  await page.evaluate(()=>localStorage.setItem('synthetic-login','native-test-only'));
  await store.write('site-synthetic',{ownerId:'synthetic-owner',storageState:await context.storageState({indexedDB:true})});
  const encrypted=await readFile(join(root,'site-synthetic.enc'));
  assert.equal(encrypted.includes(Buffer.from('native-test-only')),false);
  await context.close();await electron.close();
  electron=await _electron.launch(launchOptions);await electron.firstWindow();
  const restored=await store.read('site-synthetic');assert.equal(restored.ownerId,'synthetic-owner');
  context=await browser.newContext({storageState:restored.storageState});
  assert.equal((await context.cookies('https://session.example.test/'))[0].value,'native-test-only');
  await context.route('https://session.example.test/**',route=>route.fulfill({contentType:'text/html',body:'<title>재시작</title>'}));
  const after=await context.newPage();await after.goto('https://session.example.test/');
  assert.equal(await after.evaluate(()=>localStorage.getItem('synthetic-login')),'native-test-only');
  await context.close();await store.clear();
  await build({entryPoints:['src/pc-agent.ts'],bundle:true,platform:'node',format:'cjs',target:'node24',outfile:'.test-build/agent.cjs',external:['playwright']});
  const {PcAgent}=createRequire(import.meta.url)('../.test-build/agent.cjs');
  const agent=new PcAgent(store,()=>{},executablePath);agent.device={ownerId:'synthetic-owner'};
  try {
    const background=await agent.context('synthetic.v1','about:blank');
    const surface=await agent.loginSurface('synthetic.v1','about:blank',background);
    await surface.page.context().addCookies([{name:'synthetic-login',value:'native-handoff-only',domain:'session.example.test',path:'/'}]);
    const resumed=await surface.resume();
    assert.equal(agent.loginBrowser,null);
    assert.equal((await resumed.context().cookies('https://session.example.test/'))[0].value,'native-handoff-only');
    assert.equal((await store.read('site-synthetic-v1')).ownerId,'synthetic-owner');
    await agent.closeBrowsers();assert.equal(agent.browser,null);
  } finally {await agent.stop();await store.clear();}
  console.log(JSON.stringify({nativeCrypto:true,encryptedOnDisk:true,appRestart:true,cookieAndLocalStorageRestored:true,rendererNodeDisabled:true,closeHidesWindow:true,loginWindowReturnsToBackground:true,idleBrowserClosed:true,realSiteLogin:false}));
} finally {await browser?.close();await electron?.close();}
