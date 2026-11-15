import { EventEmitter } from "node:events";
import type { BrowserContext, CDPSession, Frame, Page, Route } from "playwright";

const redirects = new Set([301, 302, 303, 307, 308]);
const reads = new Set(["GET", "HEAD", "OPTIONS"]);
const requestGone = (error: unknown) => error instanceof Error &&
  /Invalid InterceptionId|Invalid state for continueInterceptedRequest|Target closed|Session closed|has been closed/i.test(error.message);
type GuardSession = Pick<CDPSession, "send" | "on">;
const installed = new WeakMap<BrowserContext, Awaited<ReturnType<typeof installRedirectGuard>>>();
export const contextRedirectGuard = (context: BrowserContext) => installed.get(context);

// Playwright의 공개 CDP API에는 child sessionId를 send에 전달하는 옵션이 없다.
// Target의 비평탄 세션 메시지를 사용하여 iframe 실행 전에 Fetch를 설치한다.
function childSession(parent: GuardSession, sessionId: string) {
  const events = new EventEmitter();
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  let nextId = 0, closed = false;
  const send = (method: string, params?: object) => new Promise((resolve, reject) => {
    if (closed) return reject(new Error("Session closed"));
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    void parent.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id, method, params }) })
      .catch(error => { pending.delete(id); reject(error); });
  });
  return {
    session: { send: send as CDPSession["send"], on: events.on.bind(events) as unknown as CDPSession["on"] },
    receive(message: string) {
      const data = JSON.parse(message);
      if (data.id !== undefined) {
        const callback = pending.get(data.id); pending.delete(data.id);
        if (data.error) callback?.reject(new Error(data.error.message)); else callback?.resolve(data.result);
      } else if (data.method) events.emit(data.method, data.params);
    },
    close() {
      closed = true;
      for (const callback of pending.values()) callback.reject(new Error("Session closed"));
      pending.clear(); events.emit("close"); events.removeAllListeners();
    },
  };
}

/** route는 첫 요청만 검사하므로 응답과 후속 요청을 전송 전에 별도로 검사한다. */
export async function installRedirectGuard(context: BrowserContext, page: Page,
  validateDestination: (url: string, navigation: boolean) => Promise<void>) {
  let pages = new WeakMap<Page, Promise<CDPSession>>();
  const roots = new Set<CDPSession>(), sessions = new Set<GuardSession>();
  const popupLoads = new WeakMap<Page, Promise<void>>();
  let closed = false, released = false;
  const failClosed = () => { closed = true; void context.close().catch(() => {}); };
  const enableFetch = (session: GuardSession) => session.send("Fetch.enable", { patterns: [
    { urlPattern: "*", requestStage: "Request" }, { urlPattern: "*", requestStage: "Response" },
  ] });
  const configure = async (session: GuardSession, separateFrame = false) => {
    sessions.add(session);
    const children = new Map<string, ReturnType<typeof childSession>>();
    let frameOrigin: string | undefined, frameId: string | undefined;
    session.on("Target.attachedToTarget", event => {
      const child = childSession(session, event.sessionId);
      children.set(event.sessionId, child);
      void configure(child.session, true).then(() => child.session.send("Runtime.runIfWaitingForDebugger"))
        .catch(error => { if (!requestGone(error)) failClosed(); });
    });
    session.on("Target.receivedMessageFromTarget", event => children.get(event.sessionId)?.receive(event.message));
    session.on("Target.detachedFromTarget", event => {
      children.get(event.sessionId)?.close(); children.delete(event.sessionId);
    });
    session.on("close", () => { sessions.delete(session); for (const child of children.values()) child.close(); children.clear(); });
    session.on("Fetch.requestPaused", event => { void (async () => {
      const response = event.responseStatusCode !== undefined || event.responseErrorReason !== undefined;
      try {
        if (released) {
          await session.send(response ? "Fetch.continueResponse" : "Fetch.continueRequest", { requestId: event.requestId });
          return;
        }
        if (closed) throw new Error("RUNNER_REDIRECT_GUARD_CLOSED");
        // OOPIF가 부모 프로세스로 합류하면 새 문서의 초기 요청에 interception 공백이 생긴다.
        // 재연결 이후 이미 나간 요청을 취소할 수 없으므로 다른 출처 문서 이동은 실행 전에 막는다.
        if (separateFrame && event.resourceType === "Document" && event.frameId === frameId &&
            (!frameOrigin || new URL(event.request.url).origin !== frameOrigin)) {
          failClosed();
          throw new Error("RUNNER_REDIRECT_FRAME_ORIGIN_CHANGED");
        }
        if (response && redirects.has(event.responseStatusCode!)) {
          const locations = (event.responseHeaders ?? []).filter(header => header.name.toLowerCase() === "location");
          if (locations.length !== 1 || !locations[0].value) throw new Error("RUNNER_REDIRECT_INVALID");
          // 307/308과 POST 외 301/302는 본문을 복사한다. 승인받은 쓰기의 재전송은 허용하지 않는다.
          if (!reads.has(event.request.method) &&
              !(event.request.method === "POST" && [301, 302, 303].includes(event.responseStatusCode!)))
            throw new Error("RUNNER_REDIRECT_WRITE_BLOCKED");
          await validateDestination(new URL(locations[0].value, event.request.url).href, event.resourceType === "Document");
        } else if (!response && event.redirectedRequestId) {
          if (!reads.has(event.request.method)) throw new Error("RUNNER_REDIRECT_WRITE_BLOCKED");
          await validateDestination(event.request.url, event.resourceType === "Document");
        }
        if (closed) throw new Error("RUNNER_REDIRECT_GUARD_CLOSED");
        await session.send(response ? "Fetch.continueResponse" : "Fetch.continueRequest", { requestId: event.requestId });
      } catch (error) {
        if (requestGone(error)) return;
        try { await session.send("Fetch.failRequest", { requestId: event.requestId, errorReason: "BlockedByClient" }); }
        catch (failure) { if (!requestGone(failure)) failClosed(); }
      }
    })(); });
    await enableFetch(session);
    if (separateFrame) {
      const { frameTree } = await session.send("Page.getFrameTree");
      frameId = frameTree.frame.id;
      if (frameTree.frame.url) frameOrigin = new URL(frameTree.frame.url).origin;
      session.on("Page.frameNavigated", event => {
        if (!frameOrigin && event.frame.id === frameTree.frame.id) frameOrigin = new URL(event.frame.url).origin;
      });
      await session.send("Page.enable");
    }
    await session.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: false,
      filter: [{ type: "iframe" }, { exclude: true }],
    });
  };
  async function ensureFrame(frame: Frame): Promise<CDPSession> {
    if (closed || released) throw new Error("RUNNER_REDIRECT_GUARD_CLOSED");
    const owner = frame.page();
    if (!pages.has(owner)) {
      const pending = (async () => {
        try {
          const session = await context.newCDPSession(owner);
          roots.add(session);
          session.once("close", () => roots.delete(session));
          await configure(session);
          return session;
        } catch {
          failClosed(); throw new Error("RUNNER_REDIRECT_GUARD_UNAVAILABLE");
        }
      })();
      pages.set(owner, pending);
    }
    return pages.get(owner)!;
  }
  await ensureFrame(page.mainFrame());
  async function continueRequest(route: Route) {
    if (released) return route.continue();
    const request = route.request();
    let frame: Frame;
    try { frame = request.frame(); }
    catch {
      if (closed || !request.isNavigationRequest() || request.method() !== "GET")
        throw new Error("RUNNER_REDIRECT_FRAME_UNAVAILABLE");
      // 새 창 첫 문서는 아직 Frame이 없다. 빈 문서에는 사이트 요청을 보내지 않고,
      // 새 창에 검사를 설치한 다음 원래 GET을 한 번만 전송한다.
      const known = new Set(context.pages());
      let complete!: () => void, failed!: (reason: unknown) => void;
      const completion = new Promise<void>((resolve, reject) => { complete = resolve; failed = reject; });
      void completion.catch(() => {});
      const openedPromise = context.waitForEvent("page", { predicate: opened => {
        if (known.has(opened)) return false;
        popupLoads.set(opened, completion); return true;
      }, timeout: 10000 });
      void openedPromise.catch(() => {});
      try {
        await route.fulfill({ status: 200, contentType: "text/html", body: "" });
        const opened = await openedPromise;
        const opener = await opened.opener();
        if (opened.url() !== request.url() || !opener || !pages.has(opener)) {
          failClosed(); throw new Error("RUNNER_REDIRECT_POPUP_CHANGED");
        }
        await ensureFrame(opened.mainFrame());
        const referer = await request.headerValue("referer");
        await opened.goto(request.url(), { waitUntil: "domcontentloaded", timeout: 30000, ...(referer ? { referer } : {}) });
        complete();
      } catch (error) {
        failed(error); throw error;
      }
      return;
    }
    await ensureFrame(frame);
    await route.continue();
  }
  const guard = {
    ensureFrame, continueRequest,
    async waitForPage(opened: Page) {
      // 같은 page 이벤트의 나머지 listener가 초기 GET의 완료 약속을 등록할 때까지 기다린다.
      await Promise.resolve(); await popupLoads.get(opened);
    },
    close() { closed = true; },
    async release() {
      released = true;
      for (const session of sessions) await session.send("Fetch.disable").catch(() => {});
      for (const session of roots) await session.detach().catch(() => {});
      sessions.clear(); roots.clear(); pages = new WeakMap();
    },
    async resume(current: Page) {
      if (!released) return;
      released = false; await ensureFrame(current.mainFrame());
    },
  };
  installed.set(context, guard);
  return guard;
}
