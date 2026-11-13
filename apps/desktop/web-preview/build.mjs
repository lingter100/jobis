import { build as bundle } from "esbuild";
import { build as packageApp, Platform, Arch } from "electron-builder";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PRODUCT_NAME, VERSION, WEB_ORIGIN } from "./settings.mjs";
import { normalizeExport } from "./normalize-export.mjs";
import { buildIdentity, AUTOMATION_CAPABILITIES } from "./build-options.mjs";
import { packageAutomation } from "./package-automation.mjs";

const source = dirname(fileURLToPath(import.meta.url));
const desktop = resolve(source, "..");
const web = resolve(desktop, "../web");
const started = Date.now();
const revision =
  process.env.JOBIS_DESKTOP_SOURCE_REVISION ||
  execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: desktop,
    encoding: "utf8",
  }).trim();
const { version, windowsVersion } = buildIdentity(
  process.env.JOBIS_DESKTOP_VERSION || VERSION,
  revision,
);
const exportedWeb = process.env.JOBIS_DESKTOP_STATIC_DIR;
const googleDesktopClientId = process.env.GOOGLE_OAUTH_DESKTOP_CLIENT_ID || "";
const googleDesktopClientSecret = process.env.GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET || "";
if (
  googleDesktopClientId &&
  !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleDesktopClientId)
) {
  throw new Error("GOOGLE_OAUTH_DESKTOP_CLIENT_ID_INVALID");
}
if (
  googleDesktopClientSecret &&
  !/^[A-Za-z0-9_-]{10,256}$/.test(googleDesktopClientSecret)
) {
  throw new Error("GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET_INVALID");
}
if (Boolean(googleDesktopClientId) !== Boolean(googleDesktopClientSecret)) {
  throw new Error("GOOGLE_OAUTH_DESKTOP_CREDENTIALS_INCOMPLETE");
}
const stage = join(desktop, ".web-preview", String(started));
// 검증용 빌드는 기존 설치본과 결과를 덮어쓰지 않도록 별도 경로를 선택할 수 있다.
const outputOption = process.argv.find(arg => arg.startsWith("--output-dir="));
if (outputOption === "--output-dir=") throw new Error("EMPTY_OUTPUT_DIRECTORY");
const output = outputOption
  ? resolve(outputOption.slice("--output-dir=".length))
  : join(desktop, "release", "web-preview");
const unpackedOnly = process.argv.includes("--unpacked-only");
const desktopPackage = JSON.parse(
  await readFile(join(desktop, "package.json"), "utf8"),
);

if (!["win32", "linux"].includes(process.platform) || process.arch !== "x64")
  throw new Error("WINDOWS_OR_LINUX_X64_REQUIRED");
await mkdir(stage, { recursive: true });
await mkdir(output, { recursive: true });
if (outputOption && (await readdir(output)).length)
  throw new Error("ISOLATED_OUTPUT_DIRECTORY_NOT_EMPTY");
if (exportedWeb) {
  const release = JSON.parse(
    await readFile(join(exportedWeb, ".well-known/jobis-release.json"), "utf8"),
  );
  if (release.revision !== revision || release.environment !== "dev")
    throw new Error("WEB_RELEASE_MISMATCH");
} else
  execFileSync(
    process.execPath,
    [join(web, "node_modules/next/dist/bin/next"), "build"],
    {
      cwd: web,
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_BASE_URL: WEB_ORIGIN,
        NEXT_PUBLIC_AI_API_URL: WEB_ORIGIN,
      },
    },
  );
await cp(exportedWeb || join(web, "out"), join(stage, "web"), {
  recursive: true,
});
const rscAliases = await normalizeExport(join(stage, "web"));
const automation = await packageAutomation(desktop, stage);
await bundle({
  entryPoints: [join(source, "main.mjs"), join(source, "preload.mjs")],
  outdir: stage,
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  define: {
    __JOBIS_DESKTOP_VERSION__: JSON.stringify(version),
    __JOBIS_GOOGLE_DESKTOP_CLIENT_ID__: JSON.stringify(googleDesktopClientId),
    __JOBIS_GOOGLE_DESKTOP_CLIENT_SECRET__: JSON.stringify(googleDesktopClientSecret),
  },
  external: ["electron", "playwright"],
});
await writeFile(
  join(stage, "package.json"),
  JSON.stringify(
    {
      name: "jobis-web-preview",
      version,
      main: "main.cjs",
      private: true,
      description: "현재 Jobis 웹을 포함한 Windows 시험 앱",
      author: "Jobis",
      license: "UNLICENSED",
      dependencies: automation.dependencies,
    },
    null,
    2,
  ),
);
const info = {
  version,
  windowsVersion,
  sourceRevision: revision,
  builtAt: new Date().toISOString(),
  rscAliases,
  apiOrigin: WEB_ORIGIN,
  electron: desktopPackage.devDependencies.electron,
  webBuildSource: exportedWeb ? "verified-dev-image" : "local-next-build",
  googleClientConfigured: exportedWeb
    ? null
    : Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID),
  googleDesktopClientConfigured: Boolean(googleDesktopClientId),
  googleDesktopClientSecretConfigured: Boolean(googleDesktopClientSecret),
  automaticSubmission: false,
  automaticUpdates: false,
  codeSigned: false,
  automationBrowserRevision: automation.revision,
  // 포함된 실행 계약의 식별자이며, 사이트별 완료나 최종 제출 지원을 뜻하지 않는다.
  automationCapabilities: AUTOMATION_CAPABILITIES,
};
await writeFile(join(stage, "build-info.json"), JSON.stringify(info, null, 2));
const artifactName = `Jobis-Web-Preview-${version}-${revision.slice(0, 8)}-x64.exe`;
await packageApp({
  projectDir: stage,
  targets: Platform.WINDOWS.createTarget([unpackedOnly ? "dir" : "portable"], Arch.x64),
  publish: "never",
  config: {
    extends: null,
    appId: "io.jobis.web.preview",
    productName: PRODUCT_NAME,
    electronVersion: desktopPackage.devDependencies.electron,
    ...(process.platform === "win32"
      ? { electronDist: join(desktop, "node_modules/electron/dist") }
      : {}),
    buildVersion: windowsVersion,
    directories: { output },
    files: [
      "main.cjs",
      "preload.cjs",
      "web/**/*",
      "build-info.json",
      "package.json",
      "node_modules/playwright/**/*",
      "node_modules/playwright-core/**/*",
    ],
    asar: true,
    asarUnpack: ["node_modules/playwright*/**/*"],
    extraResources: [{from: automation.browser, to: "automation-browser/" + automation.folder}],
    npmRebuild: false,
    // 실행 파일 아이콘은 웹과 같은 로고를 쓴다. 정적 웹 복사본에 포함된 파일이라 CI 빌드에도 있다.
    win: { target: "portable", signExecutable: false, icon: join(stage, "web", "brand", "jobis-app-icon.png") },
    portable: { artifactName },
  },
});
// 실행 회귀는 압축 전 동일 패키지로 먼저 확인한다. 공개 배포 기본 경로는 portable을 유지한다.
if (unpackedOnly) {
  await writeFile(join(output, "build-info.json"), JSON.stringify({...info, unpackedOnly: true}, null, 2));
  console.log(JSON.stringify({unpackedOnly: true, sourceRevision: revision, durationMs: Date.now() - started}));
  process.exit(0);
}
const artifact = join(output, artifactName);
const bytes = await readFile(artifact);
const report = {
  ...info,
  artifact: artifactName,
  bytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  durationMs: Date.now() - started,
};
await writeFile(
  join(output, "build-info.json"),
  JSON.stringify(report, null, 2),
);
await writeFile(artifact + ".sha256", `${report.sha256}  ${artifactName}\n`);
await writeFile(
  join(output, "latest.json"),
  JSON.stringify(
    {
      schemaVersion: 1,
      channel: "preview",
      platform: "win32",
      arch: "x64",
      version,
      downloadUrl: `${WEB_ORIGIN}/downloads/web-preview/${artifactName}`,
      bytes: report.bytes,
      sha256: report.sha256,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify(report, null, 2));
