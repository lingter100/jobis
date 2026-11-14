import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright";
import { installRedirectGuard } from "../src/redirect-guard.ts";

const listen = (server: Server): Promise<string> => new Promise(resolve =>
  server.listen(0, "127.0.0.1", () => resolve("http://127.0.0.1:" + (server.address() as AddressInfo).port)));
const close = (server: Server) => new Promise<void>(resolve => server.close(() => resolve()));
const browserOptions = { headless: true, ...(process.env.RUNNER_TEST_BROWSER ? { executablePath: process.env.RUNNER_TEST_BROWSER } : {}) };

test("로그인 POST의 307/308 재전송과 다단계 외부 이동을 전송 전에 차단", {
  skip: process.env.RUNNER_BROWSER_TEST !== "1", timeout: 60000,
}, async () => {
  const received: string[] = [], external: string[] = [];
  let status = 307, location = "/blocked", next = "/saved";
  const other = createServer((req, res) => { external.push(req.method + " " + req.url); req.resume(); res.end("unexpected"); });
  const externalOrigin = await listen(other);
  const server = createServer((req, res) => {
    received.push(req.method + " " + req.url);
    res.setHeader("Content-Type", "text/html");
    if (req.url === "/form") return res.end('<form method="post" action="/login"><input name="password" value="synthetic"><button>Login</button></form>');
    if (req.url === "/login") { req.resume(); req.on("end", () => { res.writeHead(status, { Location: location }); res.end(); }); return; }
    if (req.url === "/middle") { res.writeHead(302, { Location: next }); res.end(); return; }
    res.end("saved");
  });
  const origin = await listen(server), browser = await chromium.launch(browserOptions);
  const cases = [
    ...[307, 308].flatMap(code => [{ status: code, location: "/blocked" }, { status: code, location: externalOrigin + "/leak" }]),
    { status: 303, location: externalOrigin + "/leak" },
    { status: 303, location: "/middle", next: externalOrigin + "/leak" },
    ...[301, 302, 303].map(code => ({ status: code, location: "/saved", pass: true })),
  ];
  try {
    for (const scenario of cases) {
      status = scenario.status; location = scenario.location; next = "next" in scenario ? scenario.next! : "/saved";
      received.length = 0; external.length = 0;
      const context = await browser.newContext({ serviceWorkers: "block" }), page = await context.newPage();
      const guard = await installRedirectGuard(context, page, async (value, navigation) => {
        assert.equal(navigation, true);
        if (new URL(value).origin !== origin) throw new Error("SITE_NOT_ALLOWED");
      });
      await context.route("**/*", async route => {
        const request = route.request();
        if (!["GET", "HEAD", "OPTIONS"].includes(request.method()) && new URL(request.url()).pathname !== "/login") return route.abort();
        await guard.ensureFrame(request.frame());
        return route.continue();
      });
      try {
        await page.goto(origin + "/form");
        const completion = "pass" in scenario ? page.waitForURL(origin + "/saved") : page.waitForEvent("requestfailed");
        await page.evaluate(() => document.querySelector("form")!.requestSubmit());
        await completion;
        assert.equal(received.filter(value => value === "POST /login").length, 1);
        assert.equal(received.filter(value => value.startsWith("POST ")).length, 1, "승인된 원래 POST 외 재전송 없음");
        assert.deepEqual(external, [], "외부 서버 도착 없음");
        if ("pass" in scenario) assert.equal(received.filter(value => value === "GET /saved").length, 1);
      } finally { guard.close(); await context.close(); }
    }
  } finally { await browser.close(); await Promise.all([close(server), close(other)]); }
});

test("iframe 읽기의 외부 redirect와 종료한 guard의 요청을 차단", {
  skip: process.env.RUNNER_BROWSER_TEST !== "1", timeout: 30000,
}, async () => {
  const received: string[] = [];
  const server = createServer((req, res) => {
    received.push(req.url!); res.setHeader("Content-Type", "text/html");
    if (req.url === "/form") return res.end('<iframe src="/frame"></iframe>');
    if (req.url === "/redirect") { res.writeHead(302, { Location: "https://unapproved.invalid/leak" }); res.end(); return; }
    res.end("frame");
  });
  const origin = await listen(server), browser = await chromium.launch(browserOptions);
  try {
    const context = await browser.newContext(), page = await context.newPage();
    const guard = await installRedirectGuard(context, page, async value => {
      if (new URL(value).origin !== origin) throw new Error("SITE_NOT_ALLOWED");
    });
    await context.route("**/*", async route => { await guard.ensureFrame(route.request().frame()); return route.continue(); });
    await page.goto(origin + "/form");
    const frame = page.frames().find(item => item !== page.mainFrame())!;
    const failed = await frame.evaluate(async () => { try { await fetch("/redirect"); return false; } catch { return true; } });
    assert.equal(failed, true);
    assert.equal(received.filter(value => value === "/redirect").length, 1);
    guard.close();
    assert.equal(await frame.evaluate(async () => { try { await fetch("/frame"); return false; } catch { return true; } }), true);
    assert.equal(received.filter(value => value === "/frame").length, 1);
  } finally { await browser.close(); await close(server); }
});
