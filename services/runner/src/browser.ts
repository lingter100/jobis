import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { CommandCipher, Failure, Vault, digest, publicUrl } from "./security.ts";
import { startEgressProxy } from "./proxy.ts";
import { lgReadRequest } from "./lg-policy.ts";
import { installRedirectGuard } from "./redirect-guard.ts";

export const SITES = new Set(["careers.lg.com"]);
type Session = { id: string; owner: string; application: string; site: string; context: BrowserContext;
  page: Page; touched: number; created: number; seen: Map<string, number>; tail: Promise<unknown>; loginUntil: number };
export class BrowserRunner {
  vault: Vault; cipher = new CommandCipher(); sessions = new Map<string, Session>();
  browser?: Browser; proxy?: Awaited<ReturnType<typeof startEgressProxy>>; reader: string; timer?: NodeJS.Timeout;
  opening: Promise<unknown> = Promise.resolve();
  constructor(vault: Vault, reader: string) { this.vault = vault; this.reader = reader; }
  async start() {
    this.proxy = await startEgressProxy();
    this.browser = await chromium.launch({ headless: true, chromiumSandbox: true,
      proxy: { server: this.proxy.url, bypass: "<-loopback>" },
      args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] });
    this.timer = setInterval(() => { void this.expire().catch(() => {}); }, 60_000); this.timer.unref();
    await this.vault.purge();
  }
  async open(owner: string, application: string, url: string) {
    const task = this.opening.catch(() => {}).then(() => this.openOne(owner, application, url));
    this.opening = task; return task;
  }
  async openOne(owner: string, application: string, url: string) {
    await this.expire();
    const u = await publicUrl(url, SITES);
    const prior = [...this.sessions.values()].find(s => s.owner === owner && s.application === application);
    if (prior) return this.info(prior);
    if ([...this.sessions.values()].some(s => s.owner === owner && s.site === u.hostname))
      throw new Failure("SITE_ALREADY_OPEN", 409);
    if (this.sessions.size >= 2) throw new Failure("RUNNER_BUSY", 429);
    if (!this.browser) throw new Failure("RUNNER_NOT_READY", 503);
    const storageState = await this.vault.load(owner, u.hostname);
    const context = await this.browser.newContext({ viewport: { width: 1120, height: 800 },
      storageState, acceptDownloads: false, serviceWorkers: "block", locale: "ko-KR" });
    const navHosts = new Set([u.hostname]);
    const authHosts = new Set(navHosts);
    if (u.hostname === "careers.lg.com") authHosts.add("api.careers.lg.com");
    let active: Session | undefined;
    let redirectGuard: Awaited<ReturnType<typeof installRedirectGuard>> | undefined;
    await context.route("**/*", async route => {
      const req = route.request(); let target: URL;
      try { target = new URL(req.url()); } catch { await route.abort(); return; }
      if (target.protocol !== "https:" || target.username || target.password
          || req.isNavigationRequest() && !navHosts.has(target.hostname)) { await route.abort(); return; }
      // 로그인 버튼 직후의 같은 사이트 인증 요청만 허용한다. 지원서 저장·제출 POST는 차단한다.
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method())
          && !lgReadRequest(u.hostname, target, req.method())
          && (!active || Date.now() > active.loginUntil || !authHosts.has(target.hostname)
            || !/login|signin|sign-in|auth|session|certif/i.test(target.pathname))) { await route.abort(); return; }
      try {
        if (!redirectGuard) throw new Error("RUNNER_REDIRECT_GUARD_UNAVAILABLE");
        await redirectGuard.ensureFrame(req.frame());
        await route.continue(); // 실제 연결 IP는 TLS proxy에서 강제 검사한다.
      } catch { await route.abort().catch(() => {}); }
    });
    const page = await context.newPage();
    try {
      redirectGuard = await installRedirectGuard(context, page, async (value, navigation) => {
        await publicUrl(value, navigation ? navHosts : undefined);
      });
    } catch (error) { await context.close(); throw error; }
    context.on("close", () => redirectGuard?.close());
    const s: Session = { id: randomUUID(), owner, application, site: u.hostname, context, page,
      touched: Date.now(), created: Date.now(), seen: new Map(), tail: Promise.resolve(), loginUntil: 0 };
    active = s;
    context.on("page", p => { s.page = p; p.on("dialog", d => { void d.dismiss(); });
      p.on("download", d => { void d.cancel(); }); });
    page.on("dialog", d => { void d.dismiss(); }); page.on("download", d => { void d.cancel(); });
    this.sessions.set(s.id, s);
    try { await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 }); }
    catch { /* 접속 실패도 원격 화면에서 명시하며 암호/응답 본문은 로그에 쓰지 않는다. */ }
    return this.info(s);
  }
  info(s: Session) { return { sessionId: s.id, ownerId: s.owner, publicKey: this.cipher.publicKey,
    width: 1120, height: 800, site: s.site, expiresAt: new Date(s.created + 3600_000).toISOString() }; }
  async use<T>(owner: string, id: string, work: (s: Session) => Promise<T>): Promise<T> {
    const s = this.sessions.get(id);
    if (!s || s.owner !== owner) throw new Failure("SITE_SESSION_NOT_FOUND", 404);
    const task = s.tail.catch(() => {}).then(async () => {
      if (!this.sessions.has(id) || Date.now() - s.touched > 600_000 || Date.now() - s.created > 3600_000)
        throw new Failure("SITE_SESSION_EXPIRED", 409);
      s.touched = Date.now();
      if (s.page.isClosed()) { const pages = s.context.pages(); if (!pages.length) throw new Failure("SITE_SESSION_EXPIRED", 409); s.page = pages.at(-1)!; }
      return work(s);
    });
    s.tail = task; return task;
  }
  async screenshot(owner: string, id: string) {
    return this.use(owner, id, async s => {
      const url = new URL(s.page.url());
      const jpeg = await s.page.screenshot({ type: "jpeg", quality: 65, timeout: 10_000 });
      return { image: jpeg.toString("base64"), pageUrl: url.protocol === "https:" ? url.origin + url.pathname : "",
        width: 1120, height: 800 };
    });
  }
  async command(owner: string, id: string, envelope: unknown) {
    return this.use(owner, id, async s => {
      const command = this.cipher.decrypt(envelope, owner, id);
      if (typeof command.nonce !== "string" || !/^[a-f0-9-]{36}$/.test(command.nonce)
          || !Number.isFinite(command.at) || Math.abs(Date.now() - command.at) > 60_000 || s.seen.has(command.nonce))
        throw new Failure("COMMAND_EXPIRED", 409);
      for (const [nonce, at] of s.seen) if (Date.now() - at > 60_000) s.seen.delete(nonce);
      if (s.seen.size >= 200) throw new Failure("COMMAND_RATE_LIMITED", 429);
      s.seen.set(command.nonce, Date.now());
      const p = s.page;
      const loginVisible = await p.locator('input[type="password"]:visible').count() > 0;
      s.loginUntil = loginVisible ? Date.now() + 5000 : 0;
      if (command.type === "click") {
        if (![command.x, command.y].every(n => Number.isInteger(n) && n >= 0)
            || command.x >= 1120 || command.y >= 800) throw new Failure("COMMAND_INVALID");
        const allowed = await p.evaluate(({ x, y }) => {
          const e = document.elementFromPoint(x, y), button = e?.closest('button,input[type="submit"],a');
          if (!e) return false;
          const label = button?.textContent || button?.getAttribute("value") || "";
          if (/제출|지원완료|최종지원|submit\s*application/i.test(label)) return false;
          const form = button?.closest("form");
          if ((button instanceof HTMLButtonElement && button.type === "submit"
              || button instanceof HTMLInputElement && button.type === "submit") && !form?.querySelector('input[type="password"]')) return false;
          return !(e instanceof HTMLInputElement && e.type === "file");
        }, { x: command.x, y: command.y });
        if (!allowed) throw new Failure("SUBMISSION_OR_UPLOAD_DISABLED", 403);
        await p.mouse.click(command.x, command.y);
      } else if (command.type === "text") {
        if (typeof command.text !== "string" || command.text.length > 2000) throw new Failure("COMMAND_INVALID");
        const allowed = await p.evaluate(() => {
          const e = document.activeElement;
          return e instanceof HTMLInputElement && ["text", "email", "password", "tel", "number", "search"].includes(e.type);
        });
        if (!allowed) throw new Failure("ANSWER_EDITING_DISABLED", 403);
        await p.keyboard.insertText(command.text);
      } else if (command.type === "key") {
        if (!["Tab", "Shift+Tab", "Backspace", "Delete", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Escape", "Control+A", "Enter"].includes(command.key)) throw new Failure("COMMAND_INVALID");
        if (command.key === "Enter" && !await p.evaluate(() => !!document.activeElement?.closest("form")?.querySelector('input[type="password"]')))
          throw new Failure("SUBMISSION_DISABLED", 403);
        await p.keyboard.press(command.key);
      } else if (command.type === "scroll") {
        if (!Number.isFinite(command.dy) || Math.abs(command.dy) > 800) throw new Failure("COMMAND_INVALID");
        await p.mouse.wheel(0, command.dy);
      } else throw new Failure("COMMAND_INVALID");
      // 쿠키/저장소 상태는 runner 볼륨에만 암호화한다. API에는 보내지 않는다.
      await this.vault.save(s.owner, s.site, await s.context.storageState({ indexedDB: true }));
      return { status: "applied" };
    });
  }
  async capture(owner: string, id: string) {
    return this.use(owner, id, async s => {
      const url = new URL(s.page.url());
      s.loginUntil = 0;
      if (!SITES.has(url.hostname)) throw new Failure("FORM_PAGE_NOT_ALLOWED", 422);
      const reader = this.reader;
      const captured = await s.page.evaluate(({ reader }) => {
        const visible = (e: Element) => e.getClientRects().length > 0;
        if ([...document.querySelectorAll('input[type="password"]')].some(visible)) return { access: "needs_auth", stage: null, selections: [] };
        const forms = [...document.querySelectorAll("form")];
        const candidates = forms.map((f, i) => ({ f, i, fields: [...f.querySelectorAll("input,textarea,select")].filter(visible) }))
          .filter(x => x.fields.some(e => e instanceof HTMLTextAreaElement || e instanceof HTMLInputElement && e.type === "file"));
        if (candidates.length !== 1) return { access: "unreadable", stage: null, selections: [] };
        const chosen = candidates[0];
        const read = (0, eval)(reader);
        const stage = read({ selector: "form", index: chosen.i });
        if (!stage.fields.length) return { access: "unreadable", stage: null, selections: [] };
        const selections = [...chosen.f.querySelectorAll("select")].filter(e => visible(e)
          && /job|position|직무|직군|지원분야|recruit/i.test(e.id + " " + e.name + " " + [...e.labels || []].map(x => x.textContent).join(" ")))
          .slice(0, 32).map(e => ({ key: e.id || e.name, value: e.value })).filter(x => x.key && x.value);
        return { access: "authenticated", stage, selections };
      }, { reader });
      await this.vault.save(s.owner, s.site, await s.context.storageState({ indexedDB: true }));
      return { ...captured, observedAt: new Date().toISOString(), pageUrl: url.origin + url.pathname,
        pageHash: digest(url.href), authenticationBasis: "user_confirmed_current_page" };
    });
  }
  async close(owner: string, id: string, forget = true) {
    const s = this.sessions.get(id);
    if (!s || s.owner !== owner) throw new Failure("SITE_SESSION_NOT_FOUND", 404);
    this.sessions.delete(id); await s.tail.catch(() => {});
    await s.context.close(); if (forget) await this.vault.remove(s.owner, s.site);
    return { status: "revoked" };
  }
  async forget(owner: string, url: string) {
    const target = new URL(url);
    if (!SITES.has(target.hostname)) throw new Failure("SITE_NOT_ALLOWED", 422);
    for (const s of [...this.sessions.values()]) if (s.owner === owner && s.site === target.hostname)
      await this.close(owner, s.id, false);
    await this.vault.remove(owner, target.hostname);
    return { status: "revoked" };
  }
  async expire() {
    for (const s of this.sessions.values()) if (Date.now() - s.touched > 600_000 || Date.now() - s.created > 3600_000)
      await this.close(s.owner, s.id, false);
    await this.vault.purge();
  }
  async shutdown() {
    clearInterval(this.timer);
    for (const s of [...this.sessions.values()]) await this.close(s.owner, s.id, false).catch(() => {});
    await this.browser?.close(); this.proxy?.server.close();
  }
}
export async function configuredRunner() {
  const reader = await readFile(new URL("./form_dom_reader.js", import.meta.url), "utf8")
    .catch(() => readFile(new URL("../../ai/app/ai/form_dom_reader.js", import.meta.url), "utf8"));
  const runner = new BrowserRunner(new Vault(process.env.RUNNER_STATE_DIR || "/state", process.env.RUNNER_VAULT_KEY || ""), reader);
  await runner.start(); return runner;
}
