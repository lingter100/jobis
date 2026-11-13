// 실제 Electron 패키지를 격리된 비인증 세션에서 확인한다. 사용자 데이터는 쓰지 않는다.
import assert from "node:assert/strict";
import { _electron } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WEB_ORIGIN } from "./settings.mjs";

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultOutput = join(desktop, "release/web-preview");
const executablePath = process.argv[2]
  ? resolve(process.argv[2])
  : join(defaultOutput, "win-unpacked/Jobis Web Preview.exe");
const output = process.argv[2] ? resolve(dirname(executablePath), "..") : defaultOutput;
const { version: VERSION } = JSON.parse(
  await readFile(join(output, "build-info.json"), "utf8"),
);
await mkdir(output, { recursive: true });
const electron = await _electron.launch({
  executablePath,
  args: ["--jobis-web-smoke"],
  timeout: 60000,
});
const errors = [],
  networkFailures = [],
  failedAssets = [],
  pages = [];
let releaseCheck;
try {
  const page = await electron.firstWindow();
  await electron.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].show(),
  );
  await page.waitForURL(WEB_ORIGIN + "/", { waitUntil: "networkidle" });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText;
    // 화면 이동으로 취소한 Next prefetch는 통신 실패와 구분한다.
    if (error !== "net::ERR_ABORTED")
      networkFailures.push({ path: new URL(request.url()).pathname, error });
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (
      url.origin === WEB_ORIGIN &&
      !url.pathname.startsWith("/api/") &&
      response.status() >= 400
    )
      failedAssets.push({ path: url.pathname, status: response.status() });
  });
  for (const path of ["/", "/jobs/", "/calendar/", "/auto-apply/", "/auth/"]) {
    const response = await page.goto(WEB_ORIGIN + path, {
      waitUntil: "networkidle",
    });
    assert.equal(response.status(), 200, path);
    assert.equal(response.headers()["x-jobis-web-source"], "packaged", path);
    assert.ok((await page.locator("body").innerText()).length > 100, path);
    assert.equal(await page.evaluate(() => typeof window.require), "undefined");
    assert.deepEqual(
      await page.evaluate(() => ({
        isDesktop: window.jobisDesktop.isDesktop,
        version: window.jobisDesktop.version,
        startGoogleSignIn: typeof window.jobisDesktop.startGoogleSignIn,
        cancelGoogleSignIn: typeof window.jobisDesktop.cancelGoogleSignIn,
      })),
      {
        isDesktop: true,
        version: VERSION,
        startGoogleSignIn: "function",
        cancelGoogleSignIn: "function",
      },
    );
    assert.equal(
      await page.evaluate(() => Object.isFrozen(window.jobisDesktop)),
      true,
    );
    if (path === "/auto-apply/") {
      await page.getByText("최신 버전입니다", { exact: true }).waitFor();
      releaseCheck = await page.evaluate(async () => {
        const response = await fetch("/downloads/web-preview/latest.json", {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
        });
        return {
          status: response.status,
          source: response.headers.get("x-jobis-web-source"),
          version: (await response.json()).version,
        };
      });
      assert.deepEqual(releaseCheck, {
        status: 200,
        source: null,
        version: VERSION,
      });
      assert.equal(
        await page.getByRole("link", { name: "데스크톱 앱 다운로드" }).count(),
        0,
      );
      await page.reload({ waitUntil: "networkidle" });
      await page.getByText("최신 버전입니다", { exact: true }).waitFor();
    }
    const heading = await page.locator("h1").allTextContents();
    pages.push({ path, status: response.status(), heading });
    await page.screenshot({
      path: join(
        output,
        path === "/" ? "home.png" : path.split("/")[1] + ".png",
      ),
    });
  }
  await page.goto(WEB_ORIGIN + "/", { waitUntil: "networkidle" });
  const before = await page.evaluate(() => {
    window.__jobisNavigationProbe = "client-navigation";
    return performance.timeOrigin;
  });
  await page.locator('a[href="/jobs"], a[href="/jobs/"]').first().click();
  await page.waitForURL("**/jobs/");
  await page.waitForLoadState("networkidle");
  assert.equal(
    await page.evaluate(() => window.__jobisNavigationProbe),
    "client-navigation",
  );
  assert.equal(await page.evaluate(() => performance.timeOrigin), before);
  const reload = await page.reload({ waitUntil: "networkidle" });
  assert.equal(reload.headers()["x-jobis-web-source"], "packaged");
  const api = await page.evaluate(async () => {
    const jobs = await fetch("/api/v1/job-postings");
    const data = await jobs.json();
    const me = await fetch("/api/v1/auth/me", { credentials: "include" });
    const csrf = await fetch("/api/v1/auth/csrf", { credentials: "include" });
    const csrfData = await csrf.json();
    return {
      jobsStatus: jobs.status,
      jobsTotal: data.total,
      jobsCount: data.items?.length,
      anonymousMeStatus: me.status,
      csrfStatus: csrf.status,
      csrfReceived: Boolean(csrfData.data?.token || csrfData.token),
    };
  });
  assert.equal(api.jobsStatus, 200);
  assert.equal(api.anonymousMeStatus, 401);
  assert.equal(api.csrfStatus, 200);
  assert.equal(api.csrfReceived, true);
  const security = await electron.evaluate(({ BrowserWindow }) => {
    const preferences =
      BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    return {
      nodeIntegration: preferences.nodeIntegration,
      contextIsolation: preferences.contextIsolation,
      sandbox: preferences.sandbox,
      webSecurity: preferences.webSecurity,
    };
  });
  assert.deepEqual(security, {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(networkFailures, []);
  assert.deepEqual(failedAssets, []);
  const report = {
    executablePath,
    pages,
    clientNavigation: true,
    reload: true,
    desktopStatus: true,
    desktopDownloadHidden: true,
    releaseCheck,
    api,
    security,
    errors,
    networkFailures,
    failedAssets,
    realLogin: false,
    submission: false,
  };
  await writeFile(
    join(output, "smoke-result.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await writeFile(
    join(output, "smoke-failure.json"),
    JSON.stringify(
      { error: error.message, pages, errors, networkFailures, failedAssets },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await electron.close();
}
