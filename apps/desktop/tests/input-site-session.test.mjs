import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import {
  InputSiteSessions,
  inputSessionPolicy,
  scopedInputState,
  captureInputState,
  restoreInputTabState,
  inputReadbackState,
  mrsAuthenticationEntries,
} from "../src/input-site-session.mjs";
import { inputPageRequestAllowed } from "../src/input-page-policy.mjs";

test('MRS 새 연결은 최신 인증만 사용하고 입력 캐시와 다른 출처는 복제하지 않는다',()=>{
  const url='https://wins21.recruiter.co.kr/v1/applicant/resume-form/123?step=1';
  const expiry={name:'session-expires',value:new Date(Date.now()+3600_000).toISOString()};
  const baseline={cookies:[],origins:[{origin:'https://wins21.recruiter.co.kr',localStorage:[{name:'nmrs-access-token',value:'old-synthetic'}]}]};
  const current={cookies:[],origins:[{origin:'https://wins21.recruiter.co.kr',localStorage:[
    {name:'nmrs-access-token',value:'current-synthetic'},expiry,{name:'draft',value:'unsaved-synthetic'}]},
    {origin:'https://other.example',localStorage:[{name:'nmrs-access-token',value:'unrelated'}]}]};
  const original=structuredClone(current),result=inputReadbackState(baseline,current,url);
  assert.deepEqual(result,{cookies:[],origins:[{origin:'https://wins21.recruiter.co.kr',localStorage:[{name:'nmrs-access-token',value:'current-synthetic'},expiry]}]});
  assert.deepEqual(current,original);assert.throws(()=>inputReadbackState(baseline,{cookies:[],origins:[]},url),/PC_LOGIN_REQUIRED/);
});

test('MRS 인증 시각은 공식 ISO 원본만 전달하고 예전 토큰 전용 보관본에는 시각을 만들지 않는다',()=>{
  const origin='https://wins21.recruiter.co.kr',clock=Date.parse('2026-11-10T00:00:00.000Z');
  const token={name:'nmrs-access-token',value:'SYNTHETIC_NOT_A_CREDENTIAL'};
  const expiry={name:'session-expires',value:'2026-11-10T02:00:00.000Z'};
  const fixture=()=>({cookies:[],origins:[{origin,localStorage:[token,expiry,{name:'draft-cache',value:'not-authentication'}]}]});
  const source=fixture(),before=structuredClone(source);
  assert.deepEqual(mrsAuthenticationEntries(source,origin,clock),[token,expiry]);assert.deepEqual(source,before);
  const legacy=fixture();legacy.origins[0].localStorage.splice(1,1);
  assert.deepEqual(mrsAuthenticationEntries(legacy,origin,clock),[token]);
  for(const change of ['expired','invalid','notCanonical','future','duplicate','foreign']){
    const state=structuredClone(source),entries=state.origins[0].localStorage;
    if(change==='expired')entries[1].value='2026-11-09T23:59:59.999Z';
    if(change==='invalid')entries[1].value='2026-02-30T02:00:00.000Z';
    if(change==='notCanonical')entries[1].value='2026-11-10T02:00:00Z';
    if(change==='future')entries[1].value='2026-11-10T03:00:00.000Z';
    if(change==='duplicate')entries.push(expiry);
    if(change==='foreign')state.origins[0].origin='https://other.recruiter.co.kr';
    assert.throws(()=>mrsAuthenticationEntries(state,origin,clock),/PC_LOGIN_REQUIRED/,change);
  }
});

const now = Date.parse("2026-10-31T00:00:00Z");
const origin = "https://careers.example.test";
const device = {
  ownerId: "174",
  deviceId: "device-174",
  expiresAt: new Date(now + 10 * 86400_000).toISOString(),
};
const cookie = (domain, extra = {}) => ({
  name: "synthetic-login",
  value: "SYNTHETIC_SESSION_ONLY",
  domain,
  path: "/",
  expires: -1,
  httpOnly: true,
  secure: true,
  sameSite: "Lax",
  ...extra,
});
const state = () => ({
  cookies: [cookie("careers.example.test")],
  origins: [
    {
      origin,
      localStorage: [
        { name: "synthetic-login", value: "SYNTHETIC_LOCAL_ONLY" },
      ],
    },
  ],
});

test('Fairy 탭 인증은 확인한 회사의 허용 키만 보호 상태로 넘긴다',()=>{
  const fairy='https://kimm.fairy.im',policy=inputSessionPolicy(fairy);
  const raw={cookies:[],origins:[],sessionStorage:[{origin:fairy,entries:[
    {name:'access_token',value:'SYNTHETIC_ONLY'},{name:'workspace',value:'synthetic-workspace'},
    {name:'unrelated',value:'DO_NOT_COPY'}]},{origin:'https://other.fairy.im',entries:[{name:'access_token',value:'OTHER'}]}]};
  const result=scopedInputState(raw,policy,now);
  assert.deepEqual(result.sessionStorage,[{origin:fairy,entries:raw.sessionStorage[0].entries.slice(0,2)}]);
  assert.equal(scopedInputState(raw,inputSessionPolicy('https://other.fairy.im'),now).sessionStorage,undefined);
  assert.equal(raw.sessionStorage[0].entries.length,3);
});

test('Fairy 새 context에 탭 인증을 복원하고 갱신값·빈 로그아웃 값을 덮어쓰지 않는다',async()=>{
  const browser=await chromium.launch({headless:true}),fairy='https://kimm.fairy.im',policy=inputSessionPolicy(fairy);
  try{
    const source=await browser.newContext();await source.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main>synthetic</main>'}));
    const page=await source.newPage();await page.goto(fairy+'/sign-in');
    await page.evaluate(()=>{sessionStorage.setItem('access_token','SYNTHETIC_ONLY');sessionStorage.setItem('workspace','synthetic-workspace');sessionStorage.setItem('unrelated','omit');});
    const captured=await captureInputState(page,policy);assert.equal(captured.sessionStorage[0].entries.length,2);
    const context=await browser.newContext();await restoreInputTabState(context,captured,policy);
    await context.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main>synthetic</main>'}));
    const fresh=await context.newPage();await fresh.goto(fairy+'/application/application-forms/12?page=1');
    assert.equal(await fresh.evaluate(()=>sessionStorage.getItem('access_token')),'SYNTHETIC_ONLY');
    await fresh.evaluate(()=>sessionStorage.setItem('access_token','REFRESHED_SYNTHETIC'));await fresh.reload();
    assert.equal(await fresh.evaluate(()=>sessionStorage.getItem('access_token')),'REFRESHED_SYNTHETIC');
    await fresh.evaluate(()=>sessionStorage.setItem('access_token',''));await fresh.reload();
    assert.equal(await fresh.evaluate(()=>sessionStorage.getItem('access_token')),'');
    await fresh.goto('https://other.fairy.im/application');
    assert.equal(await fresh.evaluate(()=>sessionStorage.getItem('access_token')),null);
  }finally{await browser.close();}
});
function fixture() {
  const values = new Map();
  const store = {
    read: async (key) => structuredClone(values.get(key)),
    write: async (key, value) => {
      values.set(key, structuredClone(value));
    },
  };
  return { values, store, sessions: new InputSiteSessions(store, () => now) };
}
test('MRS 갱신 쿠키는 윈스 호스트로 좁히며 다른 회사·추적 쿠키는 복원하지 않는다',()=>{
  const raw={cookies:[cookie('.recruiter.co.kr',{name:'appRefreshToken'}),cookie('.recruiter.co.kr',{name:'_ga'}),cookie('other.recruiter.co.kr',{name:'appRefreshToken'})],origins:[]};
  const wins=scopedInputState(raw,inputSessionPolicy('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1'),now);
  assert.equal(wins.cookies.length,1);assert.equal(wins.cookies[0].domain,'wins21.recruiter.co.kr');
  assert.equal(raw.cookies[0].domain,'.recruiter.co.kr');
  assert.equal(scopedInputState(raw,inputSessionPolicy('https://another.recruiter.co.kr'),now).cookies.length,0);
  raw.cookies[0].httpOnly=false;assert.equal(scopedInputState(raw,inputSessionPolicy('https://wins21.recruiter.co.kr'),now).cookies.length,0);
});

test("같은 회원·기기·사이트만 복원하고 다른 사이트 상태는 별도 키로 격리", async () => {
  const { sessions, store } = fixture();
  await sessions.save(device, origin + "/apply", state());
  assert.deepEqual(
    await new InputSiteSessions(store, () => now).load(
      device,
      origin + "/edit",
    ),
    state(),
  );
  assert.equal(
    await sessions.load(device, "https://other.example.test/apply"),
    undefined,
  );
  for (const other of [
    { ...device, ownerId: "175" },
    { ...device, deviceId: "device-other" },
  ])
    await assert.rejects(
      sessions.load(other, origin),
      /PC_SESSION_OWNER_CHANGED/,
    );
});
test("새 상태는 7일 또는 기기 만료를 넘겨 복원하지 않음", async () => {
  const { sessions, store } = fixture();
  await sessions.save(device, origin, state());
  assert.equal(
    await new InputSiteSessions(store, () => now + 7 * 86400_000).load(
      device,
      origin,
    ),
    undefined,
  );
  const short = { ...device, expiresAt: new Date(now + 1000).toISOString() };
  await sessions.save(short, origin, state());
  assert.equal(
    await new InputSiteSessions(store, () => now + 1001).load(device, origin),
    undefined,
  );
  await assert.rejects(
    new InputSiteSessions(store, () => now + 1001).load(short, origin),
    /PC_SESSION_EXPIRED/,
  );
});
test("외부 origin·넓은 상위 도메인·만료 쿠키·다른 partition은 제거하고 원본은 보존", () => {
  const source = state();
  source.cookies.push(
    cookie(".example.test"),
    cookie("accounts.google.com"),
    cookie("careers.example.test", { expires: now / 1000 - 1 }),
    cookie("careers.example.test", {
      partitionKey: "https://other.example.test",
    }),
  );
  source.origins.push({
    origin: "https://accounts.google.com",
    localStorage: [{ name: "private", value: "FOREIGN_SYNTHETIC" }],
  });
  const copy = structuredClone(source);
  assert.deepEqual(
    scopedInputState(source, inputSessionPolicy(origin), now),
    state(),
  );
  assert.deepEqual(source, copy);
});
test("같은 앱의 LG 기존 키도 현재 기기 기록과 회원이 일치해야 읽음", async () => {
  const { sessions, values } = fixture();
  const lg = {
    cookies: [
      cookie(".careers.lg.com"),
      cookie("api.careers.lg.com"),
      cookie(".lg.com"),
      cookie("accounts.google.com"),
    ],
    origins: [],
  };
  values.set("site-lg-careers-v1", {
    ownerId: device.ownerId,
    storageState: lg,
  });
  await assert.rejects(
    sessions.load(device, "https://careers.lg.com/apply"),
    /PC_SESSION_OWNER_CHANGED/,
  );
  values.set("device", device);
  assert.equal(
    (await sessions.load(device, "https://careers.lg.com/apply")).cookies
      .length,
    2,
  );
  values.set("site-lg-careers-v1", { ownerId: "175", storageState: lg });
  await assert.rejects(
    sessions.load(device, "https://careers.lg.com/apply"),
    /PC_SESSION_OWNER_CHANGED/,
  );
});
test("잘못된 형식·큰 상태·평문 경로·비HTTPS는 거절", async () => {
  const { sessions } = fixture();
  for (const invalid of [
    "state.json",
    null,
    { cookies: [], origins: null },
    { cookies: [], origins: [], oversize: "x".repeat(2 * 1024 * 1024) },
  ])
    await assert.rejects(
      sessions.save(device, origin, invalid),
      /PC_SESSION_STATE_INVALID/,
    );
  for (const url of [
    "http://careers.example.test",
    "https://user:pass@careers.example.test",
    "https://careers.example.test:8443",
  ])
    assert.throws(() => inputSessionPolicy(url), /PC_SITE_UNSUPPORTED/);
});
test("확인된 LG 조회 POST만 허용하고 저장·제출·다른 사이트 POST는 차단", () => {
  const allowed = (
    url,
    method = "POST",
    source = "https://careers.lg.com",
    navigation = false,
  ) =>
    inputPageRequestAllowed(
      {
        url: () => url,
        method: () => method,
        isNavigationRequest: () => navigation,
      },
      source,
    );
  assert.equal(allowed("https://api.careers.lg.com/loginUserInfo"), true);
  assert.equal(
    allowed(
      "https://api.careers.lg.com/rmk/aplc/retrieveApplicantFormIntroduces",
    ),
    true,
  );
  for (const url of [
    "https://api.careers.lg.com/rmk/aplc/save",
    "https://api.careers.lg.com/rmk/aplc/complete",
    "https://api.careers.lg.com/loginUserInfo?extra=1",
    "https://api.careers.lg.com.evil.test/loginUserInfo",
  ])
    assert.equal(allowed(url), false);
  assert.equal(
    allowed("https://api.careers.lg.com/loginUserInfo", "POST", origin),
    false,
  );
  assert.equal(
    allowed(
      "https://api.careers.lg.com/loginUserInfo",
      "POST",
      "http://careers.lg.com",
    ),
    false,
  );
  assert.equal(
    allowed(
      "https://api.careers.lg.com/loginUserInfo",
      "POST",
      "https://careers.lg.com",
      true,
    ),
    false,
  );
});
test("실제 Chromium 새 context에서 상태 없는 기준과 보호 상태 복원 후 양식 접근 비교", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const { sessions } = fixture();
    await sessions.save(device, origin, state());
    for (const restored of [false, true]) {
      const context = await browser.newContext({
        storageState: restored
          ? await sessions.load(device, origin)
          : undefined,
      });
      await context.route(origin + "/**", async (route) => {
        const authenticated = (
          await route.request().allHeaders()
        ).cookie?.includes("synthetic-login=SYNTHETIC_SESSION_ONLY");
        await route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: authenticated
            ? '<label>지원 동기<textarea></textarea></label><script>if(localStorage.getItem("synthetic-login")!=="SYNTHETIC_LOCAL_ONLY")document.body.textContent="로그인 필요"</script>'
            : "로그인 필요",
        });
      });
      const page = await context.newPage();
      await page.goto(origin + "/apply");
      assert.equal(
        await page.getByLabel("지원 동기").count(),
        restored ? 1 : 0,
      );
      assert.equal(
        (await context.cookies("https://other.example.test")).length,
        0,
      );
      await context.close();
    }
  } finally {
    await browser.close();
  }
});
