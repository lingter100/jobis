// 로컬 정적 빌드 또는 실제 배포 웹에서 실행 환경과 다운로드를 검사한다.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { isApiPath, staticFile } from "./static-files.mjs";
import { WEB_ORIGIN } from "./settings.mjs";

const live = process.argv[2] === "--live";
if (!process.argv[2])
  throw new Error("사용법: browser-smoke.mjs 정적파일경로 또는 --live");
const root = resolve(process.argv[2]);
const output = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../release/web-preview",
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  if (!live) {
    await context.route(WEB_ORIGIN + "/**", async (route) => {
      const url = new URL(route.request().url());
      if (isApiPath(url.pathname)) return route.continue();
      const file = await staticFile(root, url.pathname);
      if (!file) return route.fulfill({ status: 404, body: "Not found" });
      return route.fulfill({
        status: 200,
        contentType: file.contentType,
        body: await readFile(file.path),
      });
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const reload of [false, true]) {
    const response = reload
      ? await page.reload({ waitUntil: "networkidle" })
      : await page.goto(WEB_ORIGIN + "/auto-apply/", {
          waitUntil: "networkidle",
        });
    assert.equal(response.status(), 200);
    await page.getByRole("link", { name: "데스크톱 앱 다운로드" }).waitFor();
    assert.equal(
      await page.evaluate(() => typeof window.jobisDesktop),
      "undefined",
    );
    assert.equal(
      await page.getByText("현재 데스크톱 앱입니다", { exact: true }).count(),
      0,
    );
  }
  const link = page.getByRole("link", { name: "데스크톱 앱 다운로드" });
  const href = await link.getAttribute("href");
  assert.equal(href, WEB_ORIGIN + "/downloads/Jobis-Web-Preview-x64.exe");
  await page.screenshot({
    path: join(output, live ? "browser-live.png" : "browser-local.png"),
  });
  let downloadResult = null;
  if (live) {
    const downloading = page.waitForEvent("download", { timeout: 30000 });
    await link.click();
    const download = await downloading;
    assert.equal(await download.failure(), null);
    assert.equal(download.suggestedFilename(), "Jobis-Web-Preview-x64.exe");
    const bytes = await readFile(await download.path());
    const info = JSON.parse(
      await readFile(join(output, "build-info.json"), "utf8"),
    );
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    assert.equal(sha256, info.sha256);
    assert.equal(bytes.length, info.bytes);
    assert.equal(bytes.subarray(0, 2).toString(), "MZ");
    downloadResult = {
      bytes: bytes.length,
      sha256,
      filename: download.suggestedFilename(),
    };
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: join(
      output,
      live ? "browser-live-mobile.png" : "browser-local-mobile.png",
    ),
  });
  assert.equal(await link.isVisible(), true);
  assert.deepEqual(errors, []);
  const report = {
    mode: live ? "live" : "local-static",
    href,
    browserStatus: true,
    reload: true,
    download: downloadResult,
    errors,
  };
  await writeFile(
    join(
      output,
      live ? "browser-live-result.json" : "browser-local-result.json",
    ),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
