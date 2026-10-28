// 실제 패키지의 버전 표시는 모의 배포 응답으로 검사한다. 서버의 latest는 변경하지 않는다.
import assert from "node:assert/strict";
import { _electron } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WEB_ORIGIN } from "./settings.mjs";

const output = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../release/web-preview",
);
const { version: VERSION } = JSON.parse(
  await readFile(join(output, "build-info.json"), "utf8"),
);
const electron = await _electron.launch({
  executablePath: process.argv[2]
    ? resolve(process.argv[2])
    : join(output, "win-unpacked/Jobis Web Preview.exe"),
  args: ["--jobis-web-smoke"],
  timeout: 60000,
});
let observedPage;
const observedRequests = [];
try {
  const page = await electron.firstWindow();
  observedPage = page;
  page.on("response", (response) => {
    if (response.url().includes("latest.json"))
      observedRequests.push({ status: response.status(), url: response.url() });
  });
  await electron.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].show(),
  );
  await page.waitForURL(WEB_ORIGIN + "/", { waitUntil: "networkidle" });
  let mode = "current";
  const later = VERSION.replace(/\d+$/, (n) => String(Number(n) + 1));
  const earlier = VERSION.replace(/\d+$/, (n) => String(Number(n) - 1));
  const manifest = (version) => ({
    schemaVersion: 1,
    channel: "preview",
    platform: "win32",
    arch: "x64",
    version,
    downloadUrl: `${WEB_ORIGIN}/downloads/web-preview/Jobis-Web-Preview-${version}-12345678-x64.exe`,
    bytes: 123,
    sha256: "a".repeat(64),
  });
  // Electron custom protocol은 CDP route 가로채기와 다르므로 화면 회귀만 fetch fixture로 분리한다.
  // 실제 서버 전송은 게시 후 smoke.mjs가 별도로 확인한다.
  await page.addInitScript(
    ({ origin, current, newer, older }) => {
      const original = window.fetch;
      window.fetch = async (input, init) => {
        if (input !== origin + "/downloads/web-preview/latest.json")
          return original(input, init);
        const mode = sessionStorage.getItem("version-fixture");
        if (mode === "failure")
          return new Response("unavailable", { status: 503 });
        if (mode === "timeout")
          return new Promise((_, reject) =>
            init.signal.addEventListener(
              "abort",
              () => reject(new Error("fixture timeout")),
              { once: true },
            ),
          );
        const data = {
          ...(mode === "outdated" ? newer : mode === "ahead" ? older : current),
        };
        if (mode === "invalid")
          data.downloadUrl = "https://example.com/untrusted.exe";
        return new Response(JSON.stringify(data), {
          headers: { "Content-Type": "application/json" },
        });
      };
    },
    {
      origin: WEB_ORIGIN,
      current: manifest(VERSION),
      newer: manifest(later),
      older: manifest(earlier),
    },
  );
  const cases = [];
  for (const [value, text] of [
    ["current", "최신 버전입니다"],
    ["outdated", "최신 버전이 아닙니다"],
    ["ahead", "서버 배포 버전보다 새로운 앱입니다"],
    ["failure", "버전을 확인할 수 없습니다"],
    ["invalid", "버전을 확인할 수 없습니다"],
    ["timeout", "버전을 확인할 수 없습니다"],
  ]) {
    mode = value;
    await page.evaluate(
      (mode) => sessionStorage.setItem("version-fixture", mode),
      mode,
    );
    await page.goto(WEB_ORIGIN + "/auto-apply/", {
      waitUntil: "domcontentloaded",
    });
    await page.getByText(text, { exact: true }).waitFor({ timeout: 15000 });
    assert.equal(
      await page.getByRole("link", { name: "최신 버전 다운로드" }).count(),
      mode === "outdated" ? 1 : 0,
    );
    if (mode === "outdated") {
      const link = page.getByRole("link", { name: "최신 버전 다운로드" });
      assert.equal(
        await link.getAttribute("href"),
        manifest(later).downloadUrl,
      );
      await electron.evaluate(({ BrowserWindow }) => {
        globalThis.__downloadTarget = null;
        BrowserWindow.getAllWindows()[0].webContents.setWindowOpenHandler(
          ({ url }) => {
            globalThis.__downloadTarget = url;
            return { action: "deny" };
          },
        );
      });
      await link.click();
      assert.equal(
        await electron.evaluate(() => globalThis.__downloadTarget),
        manifest(later).downloadUrl,
      );
    }
    if (mode !== "timeout")
      await page.screenshot({ path: join(output, `version-${mode}.png`) });
    cases.push({ mode, text });
  }
  mode = "current";
  await page.evaluate(() =>
    sessionStorage.setItem("version-fixture", "current"),
  );
  await page.getByRole("button", { name: "다시 확인" }).click();
  await page.getByText("최신 버전입니다", { exact: true }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("최신 버전입니다", { exact: true }).waitFor();
  const result = {
    version: VERSION,
    cases,
    retry: true,
    reload: true,
    downloadTarget: true,
    responseSource: "fixture",
  };
  await writeFile(
    join(output, "version-smoke-result.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  const failure = {
    error: error.message,
    observedRequests,
    banner: await observedPage
      ?.getByLabel("실행 환경")
      .innerText()
      .catch(() => "unavailable"),
  };
  await writeFile(
    join(output, "version-smoke-failure.json"),
    JSON.stringify(failure, null, 2),
  );
  console.log(JSON.stringify(failure, null, 2));
  throw error;
} finally {
  await electron.close();
}
