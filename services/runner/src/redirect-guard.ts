import type { BrowserContext, CDPSession, Frame, Page } from "playwright";

const redirects = new Set([301, 302, 303, 307, 308]);
const reads = new Set(["GET", "HEAD", "OPTIONS"]);
const requestGone = (error: unknown) => error instanceof Error &&
  /Invalid InterceptionId|Invalid state for continueInterceptedRequest|Target closed|Session closed|has been closed/i.test(error.message);

/** route는 첫 요청만 검사하므로 응답과 후속 요청을 전송 전에 별도로 검사한다. */
export async function installRedirectGuard(context: BrowserContext, page: Page,
  validateDestination: (url: string, navigation: boolean) => Promise<void>) {
  const frames = new WeakMap<Frame, Promise<CDPSession | null>>();
  let closed = false;
  const failClosed = () => { closed = true; void context.close().catch(() => {}); };
  const attach = async (target: Page | Frame) => {
    const session = await context.newCDPSession(target);
    session.on("Fetch.requestPaused", event => { void (async () => {
      const response = event.responseStatusCode !== undefined || event.responseErrorReason !== undefined;
      try {
        if (closed) throw new Error("RUNNER_REDIRECT_GUARD_CLOSED");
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
    await session.send("Fetch.enable", { patterns: [
      { urlPattern: "*", requestStage: "Request" }, { urlPattern: "*", requestStage: "Response" },
    ] });
    return session;
  };
  async function ensureFrame(frame: Frame): Promise<CDPSession | null> {
    if (closed) throw new Error("RUNNER_REDIRECT_GUARD_CLOSED");
    if (!frames.has(frame)) frames.set(frame, (async () => {
      const parent = frame.parentFrame();
      if (parent) await ensureFrame(parent);
      try { return await attach(parent ? frame : frame.page()); }
      catch (error) {
        // 같은 프로세스 iframe은 부모의 CDP 세션이 검사한다.
        if (parent && !frame.isDetached() && error instanceof Error &&
            /does not have a separate CDP session.*part of the parent frame's session/.test(error.message)) return null;
        failClosed(); throw new Error("RUNNER_REDIRECT_GUARD_UNAVAILABLE");
      }
    })());
    return frames.get(frame)!;
  }
  await ensureFrame(page.mainFrame());
  return { ensureFrame, close() { closed = true; } };
}
