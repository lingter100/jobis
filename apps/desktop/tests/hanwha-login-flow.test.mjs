import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createHanwhaLoginFlow } from "../src/hanwha-login-flow.mjs";
import {
  inputLoginRequestAllowed,
  inputPageRequestAllowed,
  inputReadbackRequestAllowed,
} from "../src/input-page-policy.mjs";
import {
  inputSessionPolicy,
  scopedInputState,
  captureInputState,
} from "../src/input-site-session.mjs";
import { openAuthenticatedInput } from "../src/input-authentication.mjs";

const origin = "https://www.hanwhain.com",
  backend = "https://hwadm.hanwhain.com";
const entries = {
  NAVER: "https://nid.naver.com/oauth2.0/authorize",
  GOOGLE: "https://accounts.google.com/o/oauth2/v2/auth",
  KAKAO: "https://kauth.kakao.com/oauth/authorize",
};
const cookie = (domain, name = "SESSION_PORTAL", extra = {}) => ({
  name,
  value: "SYNTHETIC_ONLY",
  domain,
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "None",
  expires: -1,
  ...extra,
});
function authorize(provider = "GOOGLE", changes = {}) {
  const url = new URL(entries[provider]);
  for (const [k, v] of Object.entries({
    response_type: "code",
    client_id: "synthetic",
    state: "SYNTHETIC_STATE",
    redirect_uri: origin + "/login/oauthCallback?type=" + provider,
    ...(provider === "GOOGLE"
      ? {
          scope: "openid email profile",
          access_type: "offline",
          prompt: "consent",
        }
      : {}),
    ...changes,
  }))
    url.searchParams.set(k, v);
  return url.href;
}
function callback(
  provider = "GOOGLE",
  state = "SYNTHETIC_STATE",
  path = "/login/oauthCallback",
) {
  return (
    origin +
    path +
    "?" +
    new URLSearchParams({ type: provider, state, code: "SYNTHETIC_CODE" })
  );
}
function fixture(provider = "GOOGLE") {
  let current = origin + "/portal/login/login",
    closed = false,
    clock = 0,
    bodyReads = 0;
  const frame = { url: () => current, page: () => page };
  const page = {
    url: () => current,
    mainFrame: () => frame,
    isClosed: () => closed,
  };
  const flow = createHanwhaLoginFlow(origin, () => clock);
  flow.bind(page);
  const request = (url, options = {}) => ({
    url: () => url,
    method: () => options.method ?? "GET",
    isNavigationRequest: () => options.navigation ?? true,
    resourceType: () => (options.navigation === false ? "fetch" : "document"),
    frame: () => frame,
    postData: () => {
      bodyReads++;
      throw Error("인증 본문 접근 금지");
    },
    postDataBuffer: () => {
      bodyReads++;
      throw Error("인증 본문 접근 금지");
    },
  });
  return {
    flow,
    page,
    frame,
    request,
    login: () =>
      inputLoginRequestAllowed(request(authorize(provider)), origin, flow),
    move: (value) => {
      current = value;
    },
    expire: () => {
      clock = 600001;
    },
    close: () => {
      closed = true;
    },
    reads: () => bodyReads,
  };
}

test("한화인의 확인된 3종 인증만 수동 창에서 시작하고 작업·재조회 경계는 유지한다", () => {
  for (const provider of Object.keys(entries)) {
    const f = fixture(provider),
      request = f.request(authorize(provider));
    assert.equal(f.flow.navigationAllowed(request.url()), false);
    assert.equal(inputLoginRequestAllowed(request, origin, f.flow), true);
    assert.equal(f.flow.navigationAllowed(request.url()), true);
    assert.equal(inputLoginRequestAllowed(request, origin), false);
    assert.equal(inputPageRequestAllowed(request, origin), false);
    assert.equal(inputReadbackRequestAllowed(request, origin), false);
    assert.equal(createHanwhaLoginFlow("https://other.hanwhain.com"), null);
  }
});

test("임의 redirect_uri·도메인 사칭·중복 파라미터·비HTTPS 인증 시작을 거절한다", () => {
  for (const value of [
    authorize("GOOGLE", { redirect_uri: "https://other.test/callback" }),
    authorize("GOOGLE", { response_type: "token" }),
    authorize("GOOGLE", { state: "" }),
    authorize("GOOGLE", { scope: "openid email profile other" }),
    authorize("GOOGLE") + "&state=other",
    authorize("GOOGLE") + "&continue=https://other.test",
    authorize("GOOGLE") + "#fragment",
    authorize("GOOGLE").replace(
      "accounts.google.com",
      "accounts.google.com.attacker.test",
    ),
    authorize("GOOGLE").replace("https:", "http:"),
    authorize("GOOGLE").replace(
      "accounts.google.com",
      "user@accounts.google.com",
    ),
  ]) {
    const f = fixture();
    assert.equal(
      inputLoginRequestAllowed(f.request(value), origin, f.flow),
      false,
      value,
    );
  }
  const f = fixture();
  f.move(origin + "/portal/apply/recruit/detail?rtSeq=123");
  assert.equal(f.login(), false);
  const active = fixture();
  assert.equal(active.login(), true);
  active.move(authorize());
  const invalid = authorize("GOOGLE", {
    redirect_uri: "https://other.test/callback",
  });
  assert.equal(
    inputLoginRequestAllowed(active.request(invalid), origin, active.flow),
    false,
  );
  assert.equal(active.flow.navigationAllowed(invalid), false);
});

test("인증 제공자 안의 로그인 요청만 허용하고 인증 본문을 읽지 않는다", () => {
  for (const provider of Object.keys(entries)) {
    const f = fixture(provider);
    assert.equal(f.login(), true);
    f.move(authorize(provider));
    const account =
      provider === "KAKAO"
        ? "https://accounts.kakao.com"
        : new URL(entries[provider]).origin;
    assert.equal(
      inputLoginRequestAllowed(
        f.request(account + "/login", { method: "POST" }),
        origin,
        f.flow,
      ),
      true,
    );
    assert.equal(
      inputLoginRequestAllowed(
        f.request(account + "/login", { method: "POST", navigation: false }),
        origin,
        f.flow,
      ),
      true,
    );
    assert.equal(
      inputLoginRequestAllowed(
        f.request("https://unrelated.test/write", {
          method: "POST",
          navigation: false,
        }),
        origin,
        f.flow,
      ),
      false,
    );
    assert.equal(
      inputLoginRequestAllowed(
        f.request(backend + "/new-backend/portal/api/rmResume/save", {
          method: "POST",
          navigation: false,
        }),
        origin,
        f.flow,
      ),
      false,
    );
    assert.equal(
      inputLoginRequestAllowed(
        f.request("https://static.test/login.js", { navigation: false }),
        origin,
        f.flow,
      ),
      true,
    );
    assert.equal(f.flow.authenticationPage(), null);
    assert.equal(f.reads(), 0);
  }
});

test("콜백의 제공자·state·API code를 원래 인증 흐름과 대조하며 취소도 같은 state로 복귀한다", () => {
  const f = fixture();
  assert.equal(f.login(), true);
  for (const path of ["/login/oauthCallback", "/portal/login/oauthCallback"])
    assert.equal(
      f.flow.navigationAllowed(callback("GOOGLE", "SYNTHETIC_STATE", path)),
      true,
    );
  for (const value of [
    callback("NAVER"),
    callback("GOOGLE", "OTHER"),
    callback() + "&state=OTHER",
    callback() + "&returnUrl=https://other.test",
    callback().replace("www.hanwhain.com", "other.hanwhain.com"),
  ])
    assert.equal(f.flow.navigationAllowed(value), false);
  assert.equal(
    f.flow.navigationAllowed(
      origin +
        "/login/oauthCallback?type=GOOGLE&state=SYNTHETIC_STATE&error=access_denied",
    ),
    true,
  );
  f.move(callback());
  assert.equal(f.flow.authenticationPage(), null);
  const api =
    backend +
    "/new-backend/portal/api/oauth2/callbacks/google?code=SYNTHETIC_CODE&state=SYNTHETIC_STATE";
  assert.equal(
    inputLoginRequestAllowed(
      f.request(api, { navigation: false }),
      origin,
      f.flow,
    ),
    true,
  );
  assert.equal(
    inputLoginRequestAllowed(
      f.request(api.replace("SYNTHETIC_CODE", "OTHER"), { navigation: false }),
      origin,
      f.flow,
    ),
    false,
  );
  f.expire();
  assert.equal(f.flow.navigationAllowed(callback()), false);
  f.flow.close();
  assert.equal(
    inputLoginRequestAllowed(
      f.request(origin + "/portal/login/login"),
      origin,
      f.flow,
    ),
    false,
  );
});

test("소셜 쿠키와 저장소는 버리고 한화인 API 인증·localStorage만 전달한다", () => {
  const state = {
    cookies: [
      cookie("hwadm.hanwhain.com"),
      cookie(".hanwhain.com", "tracker"),
      cookie("accounts.google.com"),
      cookie(".kakao.com"),
      cookie(".naver.com"),
    ],
    origins: [
      {
        origin,
        localStorage: [
          { name: "login_info", value: "SYNTHETIC_ENCRYPTED_ONLY" },
        ],
      },
      {
        origin: "https://accounts.google.com",
        localStorage: [{ name: "private", value: "DO_NOT_COPY" }],
      },
    ],
  };
  const copy = structuredClone(state),
    policy = inputSessionPolicy(origin),
    scoped = scopedInputState(state, policy);
  assert.deepEqual(scoped.cookies, [state.cookies[0]]);
  assert.deepEqual(scoped.origins, [state.origins[0]]);
  assert.deepEqual(state, copy);
  assert.deepEqual(
    scopedInputState(
      { cookies: [cookie(".hanwhain.com")], origins: [] },
      policy,
    ).cookies,
    [cookie("hwadm.hanwhain.com")],
  );
  for (const extra of [{ secure: false }, { httpOnly: false }, { expires: 1 }])
    assert.equal(
      scopedInputState(
        {
          cookies: [cookie("hwadm.hanwhain.com", "SESSION_PORTAL", extra)],
          origins: [],
        },
        policy,
      ).cookies.length,
      0,
    );
  assert.equal(
    scopedInputState(state, inputSessionPolicy("https://other.hanwhain.com"))
      .cookies.length,
    0,
  );
});

test("실제 Chromium 새 연결에 API 세션·login_info를 복원하고 SNS 세션을 복사하지 않는다", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const source = await browser.newContext();
    await source.addCookies([
      cookie("hwadm.hanwhain.com"),
      cookie(".google.com"),
    ]);
    await source.route("**/*", (r) =>
      r.fulfill({ contentType: "text/html", body: "<main>synthetic</main>" }),
    );
    const page = await source.newPage();
    await page.goto(origin + "/portal/main");
    await page.evaluate(() =>
      localStorage.setItem("login_info", "SYNTHETIC_ENCRYPTED_ONLY"),
    );
    const state = await captureInputState(page, inputSessionPolicy(origin));
    const fresh = await browser.newContext({ storageState: state });
    let verified = false;
    await fresh.route("**/*", async (r) => {
      if (r.request().url() === backend + "/read")
        verified = (await r.request().allHeaders()).cookie?.includes(
          "SESSION_PORTAL=SYNTHETIC_ONLY",
        );
      return r.fulfill({
        contentType: "text/html",
        body: "<main>synthetic</main>",
      });
    });
    const probe = await fresh.newPage();
    await probe.goto(origin + "/portal/main");
    assert.equal(
      await probe.evaluate(() => localStorage.getItem("login_info")),
      "SYNTHETIC_ENCRYPTED_ONLY",
    );
    await probe.goto(backend + "/read");
    assert.equal(verified, true);
    assert.equal(
      (await fresh.cookies("https://accounts.google.com")).length,
      0,
    );
  } finally {
    await browser.close();
  }
});

test("인증 팝업은 로그인 창의 한 개만 유지하고 guard 준비 뒤 복귀 창을 선택한다", async () => {
  const browser = await chromium.launch({ headless: true });
  const f = fixture();
  try {
    const context = await browser.newContext();
    await context.route("**/*", (r) =>
      r.fulfill({ contentType: "text/html", body: "<main>synthetic</main>" }),
    );
    const page = await context.newPage();
    await page.goto(origin + "/portal/login/login");
    f.flow.bind(page);
    // 실제 Page의 요청을 대신하는 동일한 authorize 요청으로 정책을 먼저 연다.
    const owner = { ...f.request(authorize()), frame: () => page.mainFrame() };
    assert.equal(inputLoginRequestAllowed(owner, origin, f.flow), true);
    let guarded = 0,
      waited = 0;
    const guard = {
      ensureFrame: async () => {
        guarded++;
      },
      waitForPage: async () => {
        waited++;
      },
    };
    const pending = context.waitForEvent("page");
    await page.evaluate((url) => window.open(url), authorize());
    const popup = await pending;
    assert.equal(await f.flow.adoptPopup(popup, guard), true);
    assert.equal(guarded, 1);
    assert.equal(waited, 1);
    assert.equal(f.flow.authenticationPage(), null);
    const extraPending = context.waitForEvent("page");
    await page.evaluate((url) => window.open(url), authorize());
    const extra = await extraPending;
    assert.equal(await f.flow.adoptPopup(extra, guard), false);
    assert.equal(extra.isClosed(), true);
    await popup.goto(callback());
    assert.equal(f.flow.authenticationPage(), null);
    await popup.goto(origin + "/portal/main");
    assert.equal(f.flow.authenticationPage(), popup);
    await popup.close();
    assert.equal(f.flow.authenticationPage(), page);
    const alien = await context.newPage();
    await alien.goto(origin + "/portal/login/login");
    assert.equal(await f.flow.adoptPopup(alien, guard), false);
    assert.equal(alien.isClosed(), true);
  } finally {
    f.flow.close();
    await browser.close();
  }
});

test("외부 인증·콜백 대기에는 자료를 관찰하지 않고 새 양식 검증 후에만 보호 저장한다", async () => {
  const f = fixture(),
    empty = { cookies: [], origins: [] };
  let captures = 0,
    saves = 0,
    probes = 0,
    loginClosed = 0;
  const controller = new AbortController(),
    timeout = setTimeout(() => controller.abort(), 3000);
  const page = (url, state) => ({
    url: () => url,
    frames: () => [],
    isClosed: () => false,
    context: () => ({ storageState: async () => state }),
  });
  const signed = {
    cookies: [cookie("hwadm.hanwhain.com"), cookie("accounts.google.com")],
    origins: [
      { origin, localStorage: [{ name: "login_info", value: "SYNTHETIC" }] },
    ],
  };
  const ready = page(origin + "/portal/apply/recruit/apply/123/456", signed);
  const pending = openAuthenticatedInput({
    job: { applicationUrl: origin + "/portal/apply/recruit/detail?rtSeq=123" },
    device: { ownerId: "1" },
    sessions: {
      load: async () => null,
      save: async (_device, _url, state) => {
        saves++;
        assert.equal(state.cookies.length, 1);
      },
    },
    check: async () => {},
    signal: controller.signal,
    pollMs: 1,
    authChanged: async () => {},
    capture: async () => {
      captures++;
      return { close: async () => {} };
    },
    openPage: async () => {
      probes++;
      return {
        page:
          probes === 1 ? page(origin + "/portal/login/login", empty) : ready,
        close: async () => {},
      };
    },
    openLogin: async () => {
      assert.equal(f.login(), true);
      f.move(authorize());
      return {
        page: f.page,
        authenticationPage: () =>
          f.flow.authenticationPage() === null ? null : ready,
        close: async () => {
          loginClosed++;
        },
      };
    },
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(captures, 0);
    assert.equal(saves, 0);
    assert.equal(probes, 1);
    f.move(callback());
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(captures, 0);
    assert.equal(saves, 0);
    f.move(origin + "/portal/main");
    const result = await pending;
    assert.equal(result.page, ready);
    assert.equal(captures, 1);
    assert.equal(saves, 1);
    assert.equal(loginClosed, 1);
    assert.equal(probes, 2);
  } finally {
    controller.abort();
    clearTimeout(timeout);
    await pending.catch(() => {});
    f.flow.close();
  }
});

for (const reason of ["cancel", "owner", "root-close"])
  test(
    "외부 인증 대기 중 " + reason + "는 관찰·저장 없이 창을 정리한다",
    async () => {
      const f = fixture(),
        controller = new AbortController(),
        empty = { cookies: [], origins: [] };
      let owner = true,
        closed = 0,
        captures = 0,
        saves = 0,
        opened;
      const ready = new Promise((resolve) => (opened = resolve));
      const pending = openAuthenticatedInput({
        job: {
          applicationUrl: origin + "/portal/apply/recruit/detail?rtSeq=123",
        },
        device: { ownerId: "1" },
        sessions: { load: async () => null, save: async () => saves++ },
        check: async () => {
          if (!owner) throw Error("PC_APP_ACCOUNT_CHANGED");
        },
        signal: controller.signal,
        pollMs: 1,
        authChanged: async () => {},
        capture: async () => {
          captures++;
          throw Error("관찰하면 안 됨");
        },
        openPage: async () => ({
          page: {
            url: () => origin + "/portal/login/login",
            frames: () => [],
            context: () => ({ storageState: async () => empty }),
          },
          close: async () => {
            closed++;
          },
        }),
        openLogin: async () => {
          assert.equal(f.login(), true);
          f.move(authorize());
          opened();
          return {
            page: f.page,
            authenticationPage: () => f.flow.authenticationPage(),
            close: async () => {
              closed++;
              f.flow.close();
            },
          };
        },
      });
      try {
        await ready;
        if (reason === "cancel") controller.abort();
        if (reason === "owner") owner = false;
        if (reason === "root-close") f.close();
        await assert.rejects(
          pending,
          reason === "cancel"
            ? { name: "AbortError" }
            : new RegExp(
                reason === "owner"
                  ? "PC_APP_ACCOUNT_CHANGED"
                  : "PC_LOGIN_WINDOW_CLOSED",
              ),
        );
        assert.equal(closed, 2);
        assert.equal(captures, 0);
        assert.equal(saves, 0);
      } finally {
        controller.abort();
        await pending.catch(() => {});
      }
    },
  );

test("동시에 열린 인증 팝업 두 개의 예약이 겹치지 않는다", async () => {
  const f = fixture();
  assert.equal(f.login(), true);
  let release,
    closed = 0;
  const opener = new Promise((resolve) => (release = resolve));
  const popup = () => ({
    opener: () => opener,
    once: () => {},
    mainFrame: () => ({}),
    url: () => authorize(),
    bringToFront: async () => {},
    close: async () => {
      closed++;
    },
  });
  const guard = { ensureFrame: async () => {}, waitForPage: async () => {} };
  const first = f.flow.adoptPopup(popup(), guard),
    second = f.flow.adoptPopup(popup(), guard);
  release(f.page);
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
  assert.equal(closed, 1);
  f.flow.close();
});
