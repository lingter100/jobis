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

test("새 창 첫 GET을 한 번만 보내고 첫 redirect부터 검사하며 다른 context에는 적용하지 않는다", {
  skip: process.env.RUNNER_BROWSER_TEST !== "1", timeout: 30000,
}, async () => {
  const received: string[] = [];
  const other = createServer((req, res) => { received.push("external " + req.url); res.end("external"); });
  const external = await listen(other);
  const server = createServer((req, res) => {
    received.push(req.url!); res.setHeader("Content-Type", "text/html");
    if (req.url === "/redirect") { res.writeHead(302, { Location: "/saved" }); res.end(); return; }
    if (req.url === "/leak") { res.writeHead(302, { Location: external + "/unexpected" }); res.end(); return; }
    res.end("synthetic");
  });
  const origin = await listen(server), browser = await chromium.launch(browserOptions);
  try {
    for (const path of ["/safe", "/redirect", "/leak"]) {
      const context = await browser.newContext(), page = await context.newPage();
      const guard = await installRedirectGuard(context, page, async value => {
        if (new URL(value).origin !== origin) throw new Error("SITE_NOT_ALLOWED");
      });
      await context.route("**/*", async route => {
        try { await guard.continueRequest(route); } catch { await route.abort().catch(() => {}); }
      });
      await page.goto(origin + "/main");
      const popup = context.waitForEvent("page");
      await page.evaluate(value => { window.open(value); }, path);
      const opened = await popup;
      if (path === "/leak") await assert.rejects(guard.waitForPage(opened));
      else {
        await guard.waitForPage(opened);
        assert.equal(opened.url(), origin + (path === "/redirect" ? "/saved" : path));
        assert.equal(await opened.locator("body").innerText(), "synthetic");
      }
      assert.equal(received.filter(value => value === path).length, 1, "원래 GET의 실제 전송은 한 번");
      assert.equal(received.filter(value => value.startsWith("external ")).length, 0);
      guard.close(); await context.close();
    }
    const unrelated = await browser.newContext(), page = await unrelated.newPage();
    await page.goto(origin + "/leak");
    assert.equal(received.filter(value => value === "external /unexpected").length, 1, "다른 context의 동작은 바꾸지 않음");
    await unrelated.close();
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

test("iframe의 별도 프로세스 진입·첫 script redirect를 검사하고 위험한 출처 복귀는 차단", {
  skip: process.env.RUNNER_BROWSER_TEST !== "1", timeout: 30000,
}, async () => {
  const received: string[] = [];
  let port: number, initialHost = "b.test";
  const server = createServer((req, res) => {
    received.push(req.headers.host + req.url!);
    res.setHeader("Content-Type", "text/html");
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.url === "/main") return res.end(`<iframe src="http://${initialHost}:${port}/frame"></iframe>`);
    const firstScript = '<script>window.redirectFinished = fetch("/redirect").catch(() => {});</script>';
    if (req.url?.startsWith("/frame")) return res.end(firstScript + `<iframe src="http://d.test:${port}/nested"></iframe>`);
    if (req.url === "/nested") return res.end(firstScript);
    if (req.url === "/redirect") { res.writeHead(302, { Location: `http://c.test:${port}/leak` }); res.end(); return; }
    res.end("synthetic");
  });
  await listen(server); port = (server.address() as AddressInfo).port;
  const browser = await chromium.launch({ ...browserOptions,
    args: ["--site-per-process", "--no-proxy-server", "--host-resolver-rules=MAP *.test 127.0.0.1"],
  });
  try {
    for (initialHost of ["b.test", "a.test"]) {
      const context = await browser.newContext({ serviceWorkers: "block" }), page = await context.newPage();
      const guard = await installRedirectGuard(context, page, async value => {
        if (new URL(value).hostname === "c.test") throw new Error("SITE_NOT_ALLOWED");
      });
      await context.route("**/*", async route => { await guard.ensureFrame(route.request().frame()); return route.continue(); });
      try {
        await page.goto(`http://a.test:${port}/main`);
        const frame = page.frames().find(item => item !== page.mainFrame())!;
        for (const [host, path] of [[initialHost, "/frame"], ["b.test", "/frame"], ["b.test", "/frame?next=1"]]) {
          const destination = `http://${host}:${port}${path}`;
          if (frame.url() !== destination) {
            await Promise.all([frame.waitForURL(destination),
              page.locator("iframe").evaluate((element, value) => element.setAttribute("src", value), destination)]);
          }
          assert.equal(page.frames().find(item => item !== page.mainFrame()), frame, "동일한 Frame 객체의 프로세스 전환");
          await frame.evaluate("window.redirectFinished");
          const nested = frame.childFrames()[0];
          assert.equal(new URL(nested.url()).hostname, "d.test", "중첩 iframe의 최초 외부 출처 진입 허용");
          await nested.evaluate("window.redirectFinished");
          assert.equal(received.filter(value => value.startsWith("c.test:")).length, 0,
            `초기 ${initialHost}, 현재 ${host}: 문서 파싱 중 요청도 외부 전송 없음`);
          assert.equal(await frame.evaluate(async () => (await fetch("/safe")).text()), "synthetic");
          await frame.evaluate(async () => { try { await fetch("/redirect"); } catch { /* 서버 수신 수로 차단을 검증한다. */ } });
          assert.equal(received.filter(value => value.startsWith("c.test:")).length, 0,
            `초기 ${initialHost}, 현재 ${host}: 외부 서버에 도착한 요청 없음`);
        }
        const stopped = context.waitForEvent("close");
        await page.locator("iframe").evaluate((element, value) => element.setAttribute("src", value),
          `http://a.test:${port}/frame?unsafe-return=1`).catch(() => {});
        await stopped;
        assert.equal(received.filter(value => value.includes("unsafe-return=1")).length, 0,
          "부모 프로세스로 합류하는 문서를 전송 전에 차단");
        assert.equal(received.filter(value => value.startsWith("c.test:")).length, 0);
      } finally { guard.close(); await context.close(); }
    }
  } finally { await browser.close(); await close(server); }
});
