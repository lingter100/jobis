import { createNativeBrowserWindow } from './native-browser-window.mjs';

const windows = new WeakMap();
const failure = code => { throw new Error(code); };

/** 기존 headless 재조회에는 적용하지 않는다. Windows에서 직접 수정할 실행 페이지에만 쓴다. */
export function interactiveBrowserOptions(platform = process.platform) {
  return platform === 'win32' ? { headless: false, contextOptions: { viewport: null } } : { headless: true, contextOptions: {} };
}

export function interactiveWindowForPage(page) { return windows.get(page) ?? null; }

/** 별도 브라우저의 첫 창을 처음부터 비활성·최소화 상태로 만든다. 사용자 탭/프로필에는 접근하지 않는다. */
export async function createInteractiveBrowserPage(browser, context, { platform = process.platform } = {}) {
  if (platform !== 'win32') return { page: await context.newPage(), interactiveWindow: null };
  if (browser.contexts().length !== 1 || browser.contexts()[0] !== context || context.pages().length !== 0)
    failure('PC_INTERACTION_CONTEXT_NOT_ISOLATED');
  const control = await browser.newBrowserCDPSession();
  let page, disposed = false, native;
  try {
    const contexts = await control.send('Target.getBrowserContexts');
    if (contexts.browserContextIds.length !== 1) failure('PC_INTERACTION_CONTEXT_NOT_ISOLATED');
    const pending = context.waitForEvent('page', { timeout: 10000 });
    pending.catch(() => {});
    const target = await control.send('Target.createTarget', { url: 'about:blank', browserContextId: contexts.browserContextIds[0],
      newWindow: true, background: true, focus: false, windowState: 'minimized' });
    page = await pending;
    const pageControl = await context.newCDPSession(page);
    try {
      const actual = await pageControl.send('Target.getTargetInfo');
      if (actual.targetInfo.targetId !== target.targetId) failure('PC_INTERACTION_TARGET_CHANGED');
    } finally { await pageControl.detach(); }
    const initial = await control.send('Browser.getWindowForTarget', { targetId: target.targetId });
    // viewport가 고정되면 Playwright 초기화가 창 크기를 바꾸며 최소화를 풀 수 있다. 조용히 성공 처리하지 않는다.
    if (initial.bounds.windowState !== 'minimized') failure('PC_INTERACTION_BACKGROUND_UNAVAILABLE');
    const windowId = initial.windowId;
    const info=await control.send('SystemInfo.getProcessInfo');
    const processId=info.processInfo.find(row=>row.type==='browser')?.id;
    native=await createNativeBrowserWindow(processId);
    const hidden=await native.command('hide');
    if(hidden.visible||hidden.enabled)failure('PC_INTERACTION_BACKGROUND_UNAVAILABLE');
    const live = () => { if (disposed || page.isClosed()) failure('PC_INTERACTION_WINDOW_CLOSED'); };
    const close = async () => { if (disposed) return; disposed = true; windows.delete(page); page.off('close', onClosed); native.close();await control.detach().catch(() => {}); };
    const onClosed = () => { void close(); };
    const state = async () => {
      if (disposed || page.isClosed()) return 'closed';
      try {
        const result=await native.command('status');
        if(!result.visible&&!result.enabled)return 'background';
        if(result.visible&&result.enabled)return 'visible';
        failure('PC_INTERACTION_WINDOW_UNAVAILABLE');
      } catch { if (disposed || page.isClosed()) return 'closed'; failure('PC_INTERACTION_WINDOW_UNAVAILABLE'); }
    };
    const interactiveWindow = {
      supported: true,
      async status() { return { supported: true, state: await state() }; },
      async show() {
        live();
        await control.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
        await native.command('show');
        await page.bringToFront();
        if (await state() !== 'visible') failure('PC_INTERACTION_WINDOW_UNAVAILABLE');
      },
      /**
       * 작업 창을 숨기지 않는다(2026-11-13 사용자 결정). AI가 작업하는 동안에도, 멈추거나 보관할 때도
       * 사용자가 화면을 보고 판단·이어가기할 수 있어야 한다. 호출 지점은 그대로 두고 창 상태만 확인한다.
       */
      async hide() {
        live();
      },
      close,
    };
    windows.set(page, interactiveWindow);page.on('close', onClosed);
    // 사용자가 진행 화면을 함께 보며 판단할 수 있게 작업 창을 처음부터 보여 준다(2026-11-13 사용자 결정).
    await interactiveWindow.show();
    return { page, interactiveWindow };
  } catch (error) {
    native?.close();await page?.close().catch(() => {});await control.detach().catch(() => {});
    if (/^PC_INTERACTION_[A-Z_]+$/.test(error?.message ?? '')) throw error;
    failure('PC_INTERACTION_BACKGROUND_UNAVAILABLE');
  }
}
