import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { captureInputPage } from "../src/approved-input-page.mjs";
import {
  inputAuthenticationRequired,
  openAuthenticatedInput,
} from "../src/input-authentication.mjs";
import { InputSiteSessions } from "../src/input-site-session.mjs";
import {
  inputLoginRequestAllowed,
  inputPageRequestAllowed,
} from "../src/input-page-policy.mjs";

const origin = "https://careers.example.test";
const syntheticCookie = (value = "VALID_SYNTHETIC") => ({
  name: "fake-session",
  value,
  domain: "careers.example.test",
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "Lax",
  expires: -1,
});
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
});

async function fixture(options = {}) {
  const contexts = new Set(),
    values = new Map(),
    events = [];
  const device = {
    ownerId: "174",
    deviceId: randomUUID(),
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
  };
  const job = {
    applicationUrl: origin + "/apply",
    postingId: "p",
    positionId: "j",
  };
  const sessions = new InputSiteSessions({
    read: async (k) => structuredClone(values.get(k)),
    write: async (k, v) => values.set(k, structuredClone(v)),
  });
  let foreground,
    probes = 0,
    loginCount = 0,
    closed = 0,
    owner = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  async function surface(url, signal, state) {
    signal.throwIfAborted();
    const context = await browser.newContext({ storageState: state });
    contexts.add(context);
    await context.route("**/*", async (route) => {
      const path = new URL(route.request().url()).pathname;
      const authorized = (await route.request().allHeaders()).cookie?.includes(
        "fake-session=VALID_SYNTHETIC",
      );
      let body;
      if (path === "/signin" || (path === "/apply" && !authorized))
        body =
          '<label>이메일<input type="email"></label><label>비밀번호<input type="password"></label><button>로그인</button>';
      else if (path === "/apply" && !options.noForm)
        body =
          "<label>지원 동기<textarea></textarea></label><button>최종 제출</button>";
      else body = "<p>로그인한 첫 화면</p>";
      await route.fulfill({ contentType: "text/html; charset=utf-8", body });
    });
    const page = await context.newPage();
    await page.goto(url);
    return {
      page,
      close: async () => {
        closed++;
        contexts.delete(context);
        await context.close();
      },
    };
  }
  if (options.existing)
    await sessions.save(device, job.applicationUrl, {
      cookies: [syntheticCookie()],
      origins: [],
    });
  const args = {
    job,
    device,
    sessions,
    signal: controller.signal,
    pollMs: 1,
    capture: captureInputPage,
    check: async () => {
      if (!owner) throw new Error("PC_APP_ACCOUNT_CHANGED");
    },
    authChanged: async (waiting) => {
      events.push(waiting);
    },
    openPage: async (...args) => {
      probes++;
      const page = await surface(...args);
      if (options.invalidFirst && probes === 2)
        await foreground.page.context().addCookies([syntheticCookie()]);
      if (options.rotate && !(await inputAuthenticationRequired(page.page, origin)))
        await page.page.context().addCookies([{...syntheticCookie('ROTATED_SYNTHETIC'),name:'write-session'}]);
      if (options.expiredWrite && probes===1) {
        page.authenticationRequired=true;
        page.loginUrl=origin+'/signin';
      }
      return page;
    },
    openLogin: async (...args) => {
      loginCount++;
      foreground = await surface(...args);
      if (options.cancel) controller.abort();
      else if (options.ownerChange) owner = false;
      else if (options.closeWindow) await foreground.page.close();
      else if (options.foreign)
        await foreground.page.goto("https://other.example.test/account");
      else {
        await foreground.page
          .context()
          .addCookies([
            syntheticCookie(
              options.invalidFirst ? "INVALID_SYNTHETIC" : "VALID_SYNTHETIC",
            ),
          ]);
        if(options.stayAuth)setTimeout(()=>controller.abort(),150);
        else await foreground.page.goto(origin + "/account");
        if(options.expiredWrite)await foreground.page.context().addCookies([{...syntheticCookie('NEW_SYNTHETIC'),name:'login-generation'}]);
        if (options.noForm) setTimeout(() => controller.abort(), 100);
      }
      return foreground;
    },
  };
  return {
    args,
    events,
    values,
    read: () => ({ probes, loginCount, closed, contexts: contexts.size }),
    close: async () => {
      clearTimeout(timeout);
      controller.abort();
      for (const c of contexts) await c.close();
    },
  };
}

test('진입 도중 도달한 인증 세션을 보존하고 로그인 뒤 승인한 원래 주소만 다시 연다',async()=>{
  const f=await fixture();let result;
  try{
    const existing=await f.args.openPage(origin+'/signin',f.args.signal,undefined);
    result=await openAuthenticatedInput({...f.args,existingSession:existing});
    assert.deepEqual(f.events,[true,false]);assert.equal(result.page.url(),f.args.job.applicationUrl);
    assert.equal(f.read().probes,2,'도달한 인증 화면을 다시 만들지 않고 로그인 완료 후 한 번 재조회한다');
    assert.equal(f.read().loginCount,1);assert.equal(existing.page.isClosed(),true);
    assert.equal(await inputAuthenticationRequired(result.page,origin),false);
  }finally{await result?.close();await f.close();}
});

test('공개 공고와 쿠키 변경만으로 아직 열린 로그인 화면을 완료 처리하지 않는다',async()=>{
  const f=await fixture({stayAuth:true});let captures=0;
  try{
    f.args.job.applicationUrl=origin+'/public';
    const existing=await f.args.openPage(origin+'/signin',f.args.signal,undefined);
    await assert.rejects(openAuthenticatedInput({...f.args,existingSession:existing,
      capture:async()=>{captures++;return{close:async()=>{}};}}),/abort/i);
    assert.equal(captures,0);assert.deepEqual(f.events,[true]);assert.equal(f.values.size,0);
    assert.equal(f.read().probes,1,'공개 공고 재조회로 인증 완료를 대신하지 않는다');
  }finally{await f.close();}
});

test("로그인 경로·보이는 비밀번호·인증번호 화면의 이메일도 지원 자료로 관찰하지 않음", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    for (const [path, secret] of [
      ["/signin", ""],
      ["/apply", '<input type="password">'],
      ["/apply", '<input autocomplete="one-time-code">'],
    ]) {
      await page.route("**/*", (r) =>
        r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: '<label>이메일<input type="email"></label>' + secret,
        }),
      );
      await page.goto(origin + path);
      assert.equal(await inputAuthenticationRequired(page, origin), true);
      await assert.rejects(
        captureInputPage(page, {
          allowedOrigin: origin,
          expectedOwnerId: "174",
          postingId: "p",
          positionId: "j",
          siteSessionId: randomUUID(),
        }),
        /PC_LOGIN_REQUIRED/,
      );
      await page.unrouteAll();
    }
    await page.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<label>지원 동기<textarea></textarea></label><input type="password" hidden>',
      }),
    );
    await page.goto(origin + "/apply");
    assert.equal(await inputAuthenticationRequired(page, origin), false);
  } finally {
    await context.close();
  }
});
test("이전 저장 재조회가 실패하면 기존 로그인과 새 로그인 모두 입력 연결을 넘기지 않음", async () => {
  for (const existing of [true, false]) {
    const f = await fixture({ existing });
    let checked = 0;
    f.args.beforeReady = async () => { checked++; throw Error("PC_INPUT_PREVIOUS_STEP_DIFFERS"); };
    try {
      await assert.rejects(openAuthenticatedInput(f.args), /PC_INPUT_PREVIOUS_STEP_DIFFERS/);
      assert.equal(checked, 1);
      assert.equal(f.read().contexts, 0);
      assert.equal(f.events.includes(false), false);
    } finally { await f.close(); }
  }
});

test("같은 앱의 유효한 저장 상태는 인증 창을 띄우지 않고 원래 양식으로 진행", async () => {
  const f = await fixture({ existing: true });
  try {
    const session = await openAuthenticatedInput(f.args);
    assert.equal(await session.page.getByLabel("지원 동기").count(), 1);
    assert.equal(f.read().loginCount, 0);
    assert.deepEqual(f.events, []);
    await session.close();
  } finally {
    await f.close();
  }
});
test("로그인 뒤 원래 주소를 새 context에서 확인한 후 창을 닫고 보호 상태 저장", async () => {
  const f = await fixture();
  try {
    const session = await openAuthenticatedInput(f.args);
    assert.deepEqual(f.events, [true, false]);
    assert.equal(f.read().loginCount, 1);
    assert.equal(f.read().contexts, 1);
    assert.equal(session.page.url(), origin + "/apply");
    assert.equal(await session.page.getByLabel("지원 동기").inputValue(), "");
    assert.equal(f.values.size, 1);
    await session.close();
  } finally {
    await f.close();
  }
});
test("인증 창 쿠키 변화만으로 성공 처리하지 않고 실패 세션 후 실제 양식 접근 확인", async () => {
  const f = await fixture({ invalidFirst: true });
  try {
    const session = await openAuthenticatedInput(f.args);
    assert.equal(f.read().probes, 3);
    assert.deepEqual(f.events, [true, false]);
    await session.close();
  } finally {
    await f.close();
  }
});
test("인증 뒤 첫 화면만 열리고 지원 양식이 없으면 완료·보호 저장하지 않음", async () => {
  const f = await fixture({ noForm: true });
  try {
    await assert.rejects(openAuthenticatedInput(f.args));
    assert.deepEqual(f.events, [true]);
    assert.equal(f.values.size, 0);
    assert.equal(f.read().contexts, 0);
  } finally {
    await f.close();
  }
});
test("사용자 창 닫기·취소·회원 변경·다른 origin에서 복귀를 중단하고 모두 정리", async () => {
  for (const [options, pattern] of [
    [{ closeWindow: true }, /PC_LOGIN_WINDOW_CLOSED/],
    [{ cancel: true }, /abort/i],
    [{ ownerChange: true }, /PC_APP_ACCOUNT_CHANGED/],
    [{ foreign: true }, /PC_INPUT_ORIGIN_CHANGED/],
  ]) {
    const f = await fixture(options);
    try {
      await assert.rejects(openAuthenticatedInput(f.args), pattern);
      assert.equal(f.values.size, 0);
      assert.equal(f.read().contexts, 0);
    } finally {
      await f.close();
    }
  }
});
test("수동 인증 요청 허용은 자동 입력 창·다른 사이트 쓰기·SNS 이동으로 확장되지 않음", () => {
  const request = (url, method = "POST", navigation = false) => ({
    url: () => url,
    method: () => method,
    isNavigationRequest: () => navigation,
  });
  assert.equal(
    inputLoginRequestAllowed(request(origin + "/signin"), origin),
    true,
  );
  assert.equal(
    inputPageRequestAllowed(request(origin + "/signin"), origin),
    false,
  );
  for (const url of [
    "https://accounts.google.com/login",
    "http://careers.example.test/signin",
    "https://careers.example.test:8443/signin",
    "https://user:pass@careers.example.test/signin",
  ])
    assert.equal(inputLoginRequestAllowed(request(url), origin), false);
  assert.equal(
    inputLoginRequestAllowed(
      request("https://accounts.google.com/login", "GET", true),
      origin,
    ),
    false,
  );
});

test('저장 세션 갱신 후의 쿠키를 기존 세션과 새 로그인 모두 보호 저장',async()=>{
  for(const existing of [false,true]) {
    const f=await fixture({existing,rotate:true});
    try {
      const session=await openAuthenticatedInput(f.args);
      const saved=await f.args.sessions.load(f.args.device,f.args.job.applicationUrl);
      assert.equal(saved.cookies.find(c=>c.name==='write-session').value,'ROTATED_SYNTHETIC');
      await session.close();
    }finally{await f.close();}
  }
});

test('조회 화면이 정상이어도 저장 세션이 만료되면 입력 전에 로그인으로 전환',async()=>{
  const f=await fixture({existing:true,expiredWrite:true});
  try {
    const session=await openAuthenticatedInput(f.args);
    assert.equal(f.read().loginCount,1);
    assert.deepEqual(f.events,[true,false]);
    assert.equal(await session.page.getByLabel('지원 동기').inputValue(),'');
    await session.close();
  }finally{await f.close();}
});
