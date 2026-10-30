// 구버전 표식만 모의하고 웹 화면·배포 JSON·다운로드는 실제 자료로 검사한다.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { staticFile, isApiPath } from "./static-files.mjs";
import { isReleasePath } from "./release-path.mjs";
import { WEB_ORIGIN as origin } from "./settings.mjs";
if (!process.argv[2])
  throw new Error("사용법: version-download-smoke.mjs 정적파일경로 또는 --live");
const output = fileURLToPath(
  new URL("../release/web-preview/", import.meta.url),
);
const info = JSON.parse(
  await readFile(join(output, "build-info.json"), "utf8"),
);
const live = process.argv[2] === "--live";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ acceptDownloads: true });
  await context.addInitScript(() => {
    window.jobisDesktop = { isDesktop: true, version: "0.1.0-preview.220" };
  });
  if (!live)
    await context.route(origin + "/**", async (route) => {
      const url = new URL(route.request().url());
      if (isApiPath(url.pathname) || isReleasePath(url.pathname))
        return route.continue();
      const file = await staticFile(resolve(process.argv[2]), url.pathname);
      return file
        ? route.fulfill({
            status: 200,
            contentType: file.contentType,
            body: await readFile(file.path),
          })
        : route.fulfill({ status: 404, body: "Not found" });
    });
  const page = await context.newPage();
  await page.goto(origin + "/auto-apply/", { waitUntil: "networkidle" });
  await page.getByText("최신 버전이 아닙니다", { exact: true }).waitFor();
  const manifestResponse = await context.request.get(
    origin + "/downloads/web-preview/latest.json",
  );
  assert.equal(manifestResponse.status(), 200);
  const manifest = await manifestResponse.json();
  assert.equal(manifest.version, info.version);
  const link = page.getByRole("link", { name: "최신 버전 다운로드" });
  assert.equal(await link.getAttribute("href"), manifest.downloadUrl);
  const downloadPromise = page.waitForEvent("download", { timeout: 30000 });
  await link.click();
  const download = await downloadPromise;
  assert.equal(await download.failure(), null);
  const data = await readFile(await download.path());
  const sha256 = createHash("sha256").update(data).digest("hex");
  assert.equal(sha256, info.sha256);
  assert.equal(sha256, manifest.sha256);
  assert.equal(data.length, manifest.bytes);
  await page.screenshot({
    path: join(
      output,
      live ? "version-live-outdated.png" : "version-local-outdated.png",
    ),
  });
  const result = {
    mode: live ? "deployed-web" : "local-static",
    nativeMarker: "simulated 0.1.0-preview.220",
    manifestSource: "live",
    version: manifest.version,
    url: manifest.downloadUrl,
    downloadedBytes: data.length,
    sha256,
    buttonClick: true,
  };
  await writeFile(
    join(
      output,
      live ? "version-live-result.json" : "version-local-result.json",
    ),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
