import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createDraftWriteGate,
  executeDraftWriteRequest,
} from "../src/draft-write-gate.mjs";
import { chromium } from "playwright";
import { inputPageRequestAllowed } from "../src/input-page-policy.mjs";
const body = Buffer.from('{"introduceList":[]}');
const sha = createHash("sha256").update(body).digest("hex");
const origin = "https://careers.lg.com",
  url = "https://api.careers.lg.com/rmk/aplc/saveApplicantFormIntroduces";
const plan = () => ({
  adapterId: "lg-introduces.v1",
  pageOrigin: origin,
  bodySha256: sha,
  maxBytes: 100,
  expiresAt: 1010,
});
const request = (extra = {}) => ({
  url: () => url,
  method: () => "POST",
  isNavigationRequest: () => false,
  redirectedFrom: () => null,
  frame: () => ({ url: () => origin + "/apply" }),
  headers: () => ({ "content-type": "application/json; charset=utf-8" }),
  postDataBuffer: () => body,
  ...extra,
});
test("허용한 정확한 요청 한 번만 승인 확인 뒤 통과", async () => {
  let checks = 0;
  const gate = createDraftWriteGate(
    plan(),
    async () => {
      checks++;
    },
    () => 1000,
  );
  assert.deepEqual(
    await Promise.all([gate.allows(request()), gate.allows(request())]),
    [true, false],
  );
  assert.equal(checks, 1);
});
for (const [name, extra] of [
  ["다른 API", { url: () => url + "/submit" }],
  ["쿼리", { url: () => url + "?submit=true" }],
  ["다른 본문", { postDataBuffer: () => Buffer.from('{"introduceList":[1]}') }],
  ["다른 method", { method: () => "PUT" }],
  ["페이지 이동", { isNavigationRequest: () => true }],
  ["리다이렉트", { redirectedFrom: () => ({}) }],
  ["다른 frame", { frame: () => ({ url: () => "https://another.test" }) }],
  ["다른 형식", { headers: () => ({ "content-type": "text/plain" }) }],
])
  test(`${name}는 허용한 저장으로 보지 않음`, async () => {
    const gate = createDraftWriteGate(
      plan(),
      async () => {},
      () => 1000,
    );
    assert.equal(await gate.allows(request(extra)), false);
    assert.equal(await gate.allows(request()), true);
  });
test("계획 변조·철회·만료·닫기·승인 대기 중 만료 차단", async () => {
  assert.throws(() =>
    createDraftWriteGate(
      { ...plan(), adapterId: "unknown" },
      async () => {},
      () => 1000,
    ),
  );
  assert.throws(() =>
    createDraftWriteGate(
      { ...plan(), expiresAt: 31001 },
      async () => {},
      () => 1000,
    ),
  );
  assert.throws(() =>
    createDraftWriteGate(
      { ...plan(), pageOrigin: "https://another.test" },
      async () => {},
      () => 1000,
    ),
  );
  let now = 1000;
  const gate = createDraftWriteGate(
    plan(),
    async () => {
      now = 1010;
    },
    () => now,
  );
  assert.equal(await gate.allows(request()), false);
  const closed = createDraftWriteGate(
    plan(),
    async () => {},
    () => 1000,
  );
  closed.close();
  assert.equal(await closed.allows(request()), false);
  const revoked = createDraftWriteGate(
    plan(),
    async () => {
      throw Error("revoked");
    },
    () => 1000,
  );
  assert.equal(await revoked.allows(request()), false);
  assert.equal(await revoked.allows(request()), false);
});

test("브라우저에서 동일 본문 POST 한 번과 fetch 리다이렉트 거절", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" }),
      page = await context.newPage();
    let writes = 0,
      redirects = 0,
      blocked = 0;
    const gate = createDraftWriteGate(
      { ...plan(), expiresAt: Date.now() + 20000 },
      async () => {},
    );
    const cors = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
    };
    await context.route("**/*", async (route) => {
      const r = route.request();
      if (
        gate.blocksRedirect(r) ||
        !(inputPageRequestAllowed(r, origin) || (await gate.allows(r)))
      ) {
        blocked++;
        await route.abort();
        return;
      }
      if (r.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: cors });
        return;
      }
      if (r.url() === url) {
        writes++;
        await route.fulfill({
          status: 302,
          headers: { ...cors, location: origin + "/submitted" },
          body: "",
        });
        return;
      }
      if (r.url().endsWith("/submitted")) redirects++;
      await route.fulfill({
        contentType: "text/html",
        body: "<title>합성 양식</title>",
      });
    });
    await page.goto(origin + "/apply");
    const redirectsSeen = [];
    page.on("request", (r) => {
      if (r.redirectedFrom()) redirectsSeen.push(r.url());
    });
    for (let i = 0; i < 2; i++)
      await assert.rejects(() =>
        executeDraftWriteRequest(page, gate, body.toString()),
      );
    assert.equal(writes, 1);
    assert.equal(redirects, 0);
    assert.equal(blocked, 1);
    assert.deepEqual(redirectsSeen, []);
    await context.close();
  } finally {
    await browser.close();
  }
});
