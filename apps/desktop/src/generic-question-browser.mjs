import { chromium } from 'playwright';
import { inputSessionPolicy, scopedInputState, restoreInputTabState } from './input-site-session.mjs';
import { closeInputBrowserResources } from './input-browser-cleanup.mjs';
import { installQuestionReadPolicy } from './generic-question-policy.mjs';
import { interactiveBrowserOptions, createInteractiveBrowserPage } from './interactive-browser-window.mjs';

/** 일반 문항 모드 전용 surface. 기존 사용자 로그인 창은 호출자가 따로 제공한다. */
export async function openGenericQuestionPage({url,executablePath,signal,storageState,assertPublicUrl,startEgressProxy,assertCurrent}){
  const target=await assertPublicUrl(url),policy=inputSessionPolicy(target.href);
  signal.throwIfAborted();await assertCurrent();
  const proxy=await startEgressProxy(),tunnels=new Set();
  proxy.server.on('connection',socket=>{tunnels.add(socket);socket.once('close',()=>tunnels.delete(socket));});
  let browser,guard,closing,interactiveWindow;
  const abort=()=>{void browser?.close().catch(()=>{});};
  const close=()=>closing??=(async()=>{guard?.close();await interactiveWindow?.close();signal.removeEventListener('abort',abort);await closeInputBrowserResources(browser,proxy,tunnels);})();
  try{
    const windowOptions=interactiveBrowserOptions();
    browser=await chromium.launch({headless:windowOptions.headless,executablePath,chromiumSandbox:true,proxy:{server:proxy.url,bypass:'<-loopback>'},
      args:['--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
    signal.addEventListener('abort',abort,{once:true});signal.throwIfAborted();
    const state=storageState?scopedInputState(storageState,policy):null;
    const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',locale:'ko-KR',...windowOptions.contextOptions,
      ...(state?{storageState:{cookies:state.cookies,origins:state.origins}}:{})});
    if(state)await restoreInputTabState(context,state,policy);
    const surface=await createInteractiveBrowserPage(browser,context),page=surface.page;interactiveWindow=surface.interactiveWindow;
    guard=await installQuestionReadPolicy({page,allowedOrigin:target.origin,readOrigins:policy.origins,assertCurrent,assertPublicUrl});
    await page.goto(target.href,{waitUntil:'domcontentloaded',timeout:30000});
    return {page,audit:guard.audit,close,interactiveWindow};
  }catch(error){await close();throw error;}
}
