// --live는 새 합성 계정으로 개발 API의 연결/재시작/로그아웃/해제를 검증한다.
// 채용 사이트 작업을 만들지 않으며 기존 계정·기기·세션을 사용하지 않는다.
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { _electron } from "playwright";
import { WEB_ORIGIN } from "./settings.mjs";

if (!process.argv.includes("--live")) throw new Error("EXPLICIT_LIVE_DEVELOPMENT_TEST_REQUIRED");
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(desktop, "release/web-preview");
const testRoot = await mkdtemp(join(tmpdir(), "jobis-native-174-"));
const userData = join(testRoot, "app-state");
const credentials = {email: `automation174-${randomBytes(8).toString("hex")}@example.invalid`,
  password: randomBytes(24).toString("base64url") + "!aA1"};
const report = {contract: "desktop-automation-smoke.v1", realDevelopmentApi: true, realRecruitingSite: false};
let electron, page, created = false;
async function launch() {
  electron = await _electron.launch({executablePath: join(output, "win-unpacked/Jobis Web Preview.exe"),
    args: ["--jobis-test-user-data=" + userData], timeout: 60000});
  page = await electron.firstWindow();
  await page.goto(WEB_ORIGIN + "/auto-apply/", {waitUntil: "domcontentloaded"});
  await page.waitForFunction(() => !!window.jobisAutomation, {timeout: 15000});
}
async function api(path, method = "GET", body) {
  return page.evaluate(async ({path, method, body}) => {
    let headers = {"Content-Type": "application/json"};
    if (method !== "GET") {
      const r = await fetch("/api/v1/auth/csrf", {credentials: "include"});
      if (!r.ok) throw Error("CSRF_FAILED");
      const c = await r.json(); headers[c.headerName] = c.token;
    }
    const r = await fetch("/api/v1" + path, {method, credentials: "include", headers,
      body: body === undefined ? undefined : JSON.stringify(body)});
    const data = await r.json().catch(() => null);
    return {status: r.status, id: data?.id, code: data?.code};
  }, {path, method, body});
}
async function state(name) {
  await page.waitForFunction(async target => (await window.jobisAutomation.status()).state === target,
    name, {timeout: 30000});
}
try {
  await launch(); await state("account_required");
  assert.equal(await page.evaluate(() => typeof window.require), "undefined");
  report.rendererNodeDisabled = true;
  const signup = await api("/auth/signup", "POST", {...credentials, nickname: "앱연결검증174", termsAgreed: true, privacyAgreed: true});
  assert.equal(signup.status, 200, signup.code); created = true;
  await page.reload({waitUntil: "domcontentloaded"}); await state("disconnected");
  await page.getByRole("button", {name: "이 앱을 내 계정에 연결", exact: true}).click();
  await state("ready");
  assert.equal((await page.evaluate(() => window.jobisAutomation.status())).ownerId, String(signup.id));
  report.centralPairing = true;
  const files = await readdir(join(userData, "automation-protected"));
  assert.ok(files.includes("device.enc"));
  const encrypted = await readFile(join(userData, "automation-protected", "device.enc"));
  assert.equal(encrypted.includes(Buffer.from('"credential"')), false); report.encryptedOnDisk = true;
  await electron.close(); electron = null;
  await launch(); await state("ready"); report.appRestart = true;
  assert.equal((await api("/auth/logout", "POST")).status, 204);
  await state("account_required"); report.logoutStopsClaiming = true;
  assert.equal((await api("/auth/login", "POST", credentials)).status, 200);
  await page.reload({waitUntil: "domcontentloaded"}); await state("ready");
  await page.getByRole("button", {name: "이 앱 연결 해제", exact: true}).click();
  await state("disconnected");
  assert.deepEqual(await readdir(join(userData, "automation-protected")), []); report.revokedAndCleared = true;
  await page.goto(WEB_ORIGIN + "/");
  assert.equal(await page.evaluate(async () => {try {await window.jobisAutomation.status();return false;}catch{return true;}}), true);
  report.otherRouteRejected = true;
  await page.goto(WEB_ORIGIN + "/auto-apply/");
  await page.evaluate(() => {const iframe = document.createElement("iframe");iframe.src = "/auto-apply/";document.body.appendChild(iframe);});
  const frame = await page.locator("iframe").elementHandle();
  const child = await frame.contentFrame();
  await child.waitForLoadState("domcontentloaded");
  assert.equal(await child.evaluate(() => typeof window.jobisAutomation), "undefined"); report.childFrameRejected = true;
} finally {
  if (created && page && !page.isClosed()) {
    await api("/auth/login", "POST", credentials).catch(() => {});
    // 이 실행이 만든 합성 계정만 정리한다. 실제 사용자 계정은 전달받지 않는다.
    const cleanup = await api("/account/withdrawal", "POST", {password: credentials.password, confirmation: "회원 탈퇴"}).catch(() => null);
    report.testAccountRemoved = cleanup?.status === 204;
    if (!report.testAccountRemoved) {
      await writeFile(join(testRoot, "cleanup-private.json"), JSON.stringify(credentials), {mode: 0o600});
      report.cleanupPending = true;
    }
  }
  await electron?.close();
  await mkdir(output, {recursive: true});
  await writeFile(join(output, "automation-smoke.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
