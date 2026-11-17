import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(new URL("../../../desktop/package.json", import.meta.url));
const { chromium } = require("playwright"),
  { build } = require("esbuild");
const web = fileURLToPath(new URL("../..", import.meta.url));
const browserPath =
  process.env.JOBIS_TEST_BROWSER ??
  fileURLToPath(
    new URL("../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe", import.meta.url),
  );
const origin = "https://jobis.example.test";
const stubs = {
  "next/link": `export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  "@/features/auth/components/AuthProvider": `export function useAuth(){return {status:'authenticated',user:{id:1}}}`,
  "@/features/application-status/components/LoginGate": `export function LoginGate(){return null}`,
  "@/features/auto-apply/components/DesktopAppStatus": `export function DesktopAppStatus(){return null}`,
  "@/lib/desktop": `export function useIsDesktop(){return true}`,
  "./AutomationWorkPreview": `export function AutomationWorkPreview(){return null}`,
};
const bundle = await build({
  stdin: {
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import{PcConnectionPage}from'./src/features/application-form/PcConnectionPage';createRoot(document.getElementById('root')).render(<PcConnectionPage/>);`,
    resolveDir: web,
    loader: "tsx",
  },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  define: { "process.env.NEXT_PUBLIC_API_BASE_URL": JSON.stringify(origin) },
  plugins: [
    {
      name: "screen-stubs",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (a) =>
          a.path in stubs ? { path: a.path, namespace: "stub" } : undefined,
        );
        b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({
          contents: stubs[a.path],
          loader: "tsx",
          resolveDir: web,
        }));
      },
    },
  ],
});

const device = (n, online) => ({
  deviceId: `0000000${n}-0000-4000-8000-000000000000`,
  label: "Windows PC",
  online,
  expiresAt: "2099-01-01T00:00:00Z",
});
const none = { state: "disconnected", message: "", connectionCode: "", ownerId: "", lastJob: "" };
const pending = { ...none, state: "pairing", connectionCode: "ABCDE12345" };
const ready = { ...none, state: "ready", ownerId: "1" };
const fail = (code, status) => (route) => route.fulfill({ status, json: { code } });

/** 앱의 연결 통로와 서버 응답을 흉내 낸다. approve는 연결 요청마다 차례로 쓰는 응답이다. */
async function open(browser, { app = none, devices = [], approve = [], connectError = "" } = {}) {
  const page = await browser.newPage();
  const server = { devices, approve: [...approve], revoked: [] };
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/auth/csrf")
      return route.fulfill({ json: { token: "t", headerName: "X-XSRF-TOKEN" } });
    if (path === "/api/v1/pc-question-devices") return route.fulfill({ json: server.devices });
    if (path === "/api/v1/pc-question-devices/approve") return server.approve.shift()(route);
    if (path.startsWith("/api/v1/pc-question-devices/") && path.endsWith("/revoke")) {
      server.revoked.push(path);
      return route.fulfill({ json: { revoked: true } });
    }
    return route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' });
  });
  await page.goto(origin + "/pc-connect/");
  await page.evaluate(
    ([state, pairing, error]) => {
      const app = (window.app = { state, calls: [], error });
      const failure = (code) =>
        new Error(`Error invoking remote method 'jobis:automation:connect': Error: ${code}`);
      window.jobisAutomation = {
        status: async () => ({ ...app.state }),
        connect: async () => {
          app.calls.push("connect");
          if (app.error) throw failure(app.error);
          return { ...(app.state = pairing) };
        },
        disconnect: async () => {
          app.calls.push("disconnect");
          return {
            ...(app.state = { ...state, state: "disconnected", connectionCode: "", ownerId: "" }),
          };
        },
      };
    },
    [app, pending, connectError],
  );
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const panel = page.getByRole("region", { name: "이 앱의 자동화 연결" });
  await panel.getByRole("status").first().waitFor();
  return {
    page,
    panel,
    server,
    status: () => panel.getByRole("status").first().innerText(),
    button: (name) => panel.getByRole("button", { name, exact: true }),
    setApp: (state) => page.evaluate((value) => (window.app.state = value), state),
    calls: () => page.evaluate(() => window.app.calls),
  };
}

test("연결하지 못한 이유를 원인별로 안내하고, 실패한 뒤에는 해제 대신 다시 연결을 보여 준다", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  const cases = [
    [
      "5대 제한",
      { approve: [fail("PC_DEVICE_LIMIT", 409)] },
      /연결된 PC가 5대라 더 연결할 수 없어요\. 아래 목록에서/,
    ],
    [
      "서버 오류",
      { approve: [(route) => route.fulfill({ status: 502, body: "<html>" })] },
      /Jobis 서버가 응답하지 않아요/,
    ],
    ["응답 없음", { approve: [(route) => route.abort()] }, /Jobis 서버가 응답하지 않아요/],
    ["로그인 풀림", { approve: [fail("AUTHENTICATION_REQUIRED", 401)] }, /로그인이 풀렸어요/],
    ["시도 제한", { connectError: "PC_PAIRING_RATE_LIMITED" }, /연결 시도가 많아 잠시 막혔어요/],
    [
      "앱의 서버 연결 실패",
      { connectError: "PC_RESPONSE_INVALID" },
      /Jobis 서버가 응답하지 않아요/,
    ],
    ["앱의 저장 실패", { connectError: "PC_SESSION_STORAGE_FAILED" }, /앱의 보호 저장소에/],
    ["앱의 로그인 확인 실패", { connectError: "PC_APP_SESSION_UNAVAILABLE" }, /앱의 로그인 상태를/],
    ["그 밖의 실패", { connectError: "PC_UNKNOWN_FAILURE" }, /이 앱을 연결하지 못했어요/],
  ];
  try {
    for (const [name, options, expected] of cases) {
      const view = await open(browser, options);
      assert.equal(await view.status(), "연결되지 않았어요.", name);
      await view.button("이 앱을 내 계정에 연결").click();
      assert.match(await view.panel.getByRole("alert").innerText(), expected, name);
      assert.equal(await view.status(), "아직 연결되지 않았어요.", name);
      assert.equal(await view.button("다시 연결").count(), 1, name);
      assert.equal(await view.button("이 앱 연결 해제").count(), 0, name);
      await view.page.close();
    }
  } finally {
    await browser.close();
  }
});

test("인터넷이 끊겼으면 서버 문제와 나눠 안내한다", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  try {
    const view = await open(browser, { approve: [(route) => route.abort("internetdisconnected")] });
    await view.page.evaluate(() =>
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false }),
    );
    await view.button("이 앱을 내 계정에 연결").click();
    assert.match(await view.panel.getByRole("alert").innerText(), /인터넷에 연결되지 않았어요/);
  } finally {
    await browser.close();
  }
});

test("연결 해제는 한 번 더 확인한 뒤에만 보내고 함께 끝나는 작업을 알린다", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  try {
    const view = await open(browser, { app: ready, devices: [device(1, true)] });
    const revoke = view.page.getByRole("button", { name: "연결 해제", exact: true });
    const warning = view.page.getByText("진행 중인 문항 확인·자동 입력·임시 저장 작업도 함께", {
      exact: false,
    });
    await revoke.click();
    await warning.waitFor();
    assert.deepEqual(view.server.revoked, []);
    await view.page.getByRole("button", { name: "취소", exact: true }).click();
    assert.equal(await warning.count(), 0);
    assert.deepEqual(view.server.revoked, []);
    // 다시 누르면 확인 상자의 단추만 남고, 그 단추를 눌러야 해제를 보낸다.
    await revoke.click();
    await warning.waitFor();
    assert.equal(await revoke.count(), 1);
    view.server.devices = [];
    await revoke.click();
    await view.page.getByText("PC 연결을 해제했습니다.", { exact: false }).waitFor();
    assert.deepEqual(view.server.revoked, [
      `/api/v1/pc-question-devices/${device(1, true).deviceId}/revoke`,
    ]);
    await view.page.getByText("0/5대").waitFor();
  } finally {
    await browser.close();
  }
});

test("5대가 꽉 차면 꺼진 PC까지 펼쳐 해제할 대상을 보여 준다", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  try {
    const devices = [
      device(1, true),
      device(2, true),
      device(3, false),
      device(4, false),
      device(5, false),
    ];
    const view = await open(browser, { devices, approve: [fail("PC_DEVICE_LIMIT", 409)] });
    await view.page.getByText("5/5대").waitFor();
    assert.equal(
      await view.page.getByRole("button", { name: "연결 해제", exact: true }).count(),
      2,
    );
    await view.button("이 앱을 내 계정에 연결").click();
    await view.panel.getByRole("alert").waitFor();
    assert.equal(
      await view.page.getByRole("button", { name: "연결 해제", exact: true }).count(),
      5,
    );
    // 자리를 비운 뒤 연결되면 앞선 실패 안내는 남기지 않는다.
    await view.setApp(ready);
    await view.panel.getByText("연결됐어요.").waitFor();
    assert.equal(await view.panel.getByRole("alert").count(), 0);
  } finally {
    await browser.close();
  }
});

test("연결에 성공하면 확인 중을 거쳐 연결됨으로 바뀌고 그때만 해제 단추가 보인다", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  try {
    const view = await open(browser, {
      approve: [(route) => route.fulfill({ json: { connected: true } })],
    });
    await view.page.getByText("0/5대").waitFor();
    view.server.devices = [device(1, true)];
    await view.button("이 앱을 내 계정에 연결").click();
    await view.panel.getByText("연결을 확인하고 있어요.").waitFor();
    // 서버는 받아들였지만 앱은 아직 준비 상태다. 이때 단추를 보여 주면 연결 여부를 알 수 없다.
    assert.equal(await view.panel.getByRole("button").count(), 0);
    assert.equal(await view.panel.getByRole("alert").count(), 0);
    await view.page.getByText("1/5대").waitFor();
    await view.setApp(ready);
    await view.panel.getByText("연결됐어요.").waitFor();
    assert.equal(await view.button("이 앱 연결 해제").count(), 1);
    assert.equal(await view.button("다시 연결").count(), 0);
    assert.equal(await view.button("이 앱을 내 계정에 연결").count(), 0);
  } finally {
    await browser.close();
  }
});

test("준비 시간이 지났으면 안내 없이 새로 준비해 한 번 더 연결한다", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  try {
    const view = await open(browser, {
      app: pending,
      approve: [
        fail("PC_CONNECTION_CODE_INVALID", 404),
        (route) => route.fulfill({ json: { connected: true } }),
      ],
    });
    assert.equal(await view.status(), "아직 연결되지 않았어요.");
    assert.equal(await view.button("이 앱 연결 해제").count(), 0);
    await view.button("다시 연결").click();
    await view.panel.getByText("연결을 확인하고 있어요.").waitFor();
    assert.deepEqual(await view.calls(), ["disconnect", "connect"]);
    assert.equal(await view.panel.getByRole("alert").count(), 0);
  } finally {
    await browser.close();
  }
});

test("연결된 상태의 안내와 해제, 밖에서 끊긴 연결을 구분해 보여 준다", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  try {
    const view = await open(browser, { app: ready, devices: [device(1, true)] });
    assert.equal(await view.status(), "연결됐어요.");
    await view.setApp({ ...ready, state: "offline" });
    await view.panel
      .getByText("연결돼 있지만 서버와 통신이 끊겼어요. 자동으로 다시 시도해요.")
      .waitFor();
    assert.equal(await view.button("이 앱 연결 해제").count(), 1);
    await view.setApp({ ...ready, state: "applying", message: "PC가 지원서를 채우고 있습니다." });
    await view.panel.getByText("PC가 지원서를 채우고 있습니다.").waitFor();
    await view.setApp(ready);
    await view.panel.getByText("연결됐어요.").waitFor();
    view.server.devices = [];
    await view.button("이 앱 연결 해제").click();
    await view.panel.getByText("이 앱의 연결을 해제했어요.", { exact: false }).waitFor();
    assert.equal(await view.status(), "연결되지 않았어요.");
    assert.equal(await view.button("이 앱을 내 계정에 연결").count(), 1);
    await view.page.getByText("0/5대").waitFor();
    assert.match(
      await view.page.locator("body").innerText(),
      /‘이 앱을 내 계정에 연결’을 눌러 주세요/,
    );
    assert.doesNotMatch(await view.page.locator("body").innerText(), /LG Careers/);

    const other = await open(browser, { app: ready });
    await other.setApp(none);
    await other.panel.getByText("연결이 만료되거나 해제됐어요. 다시 연결해 주세요.").waitFor();
    assert.equal(await other.button("이 앱 연결 해제").count(), 0);
  } finally {
    await browser.close();
  }
});
