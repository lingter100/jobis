import { build as bundle } from "esbuild";
import { build as packageApp, Platform, Arch } from "electron-builder";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PRODUCT_NAME, VERSION, WEB_ORIGIN } from "./settings.mjs";
import { normalizeExport } from "./normalize-export.mjs";

const source = dirname(fileURLToPath(import.meta.url));
const desktop = resolve(source, "..");
const web = resolve(desktop, "../web");
const started = Date.now();
const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: desktop,
  encoding: "utf8",
}).trim();
const stage = join(desktop, ".web-preview", String(started));
const output = join(desktop, "release", "web-preview");
const desktopPackage = JSON.parse(
  await readFile(join(desktop, "package.json"), "utf8"),
);

if (process.platform !== "win32" || process.arch !== "x64")
  throw new Error("WINDOWS_X64_REQUIRED");
await mkdir(stage, { recursive: true });
await mkdir(output, { recursive: true });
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
await cp(join(web, "out"), join(stage, "web"), { recursive: true });
const rscAliases = await normalizeExport(join(stage, "web"));
await bundle({
  entryPoints: [join(source, "main.mjs"), join(source, "preload.mjs")],
  outdir: stage,
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  external: ["electron"],
});
await writeFile(
  join(stage, "package.json"),
  JSON.stringify(
    {
      name: "jobis-web-preview",
      version: VERSION,
      main: "main.cjs",
      private: true,
      description: "현재 Jobis 웹을 포함한 Windows 시험 앱",
      author: "Jobis",
      license: "UNLICENSED",
    },
    null,
    2,
  ),
);
const info = {
  version: VERSION,
  sourceRevision: revision,
  builtAt: new Date().toISOString(),
  rscAliases,
  apiOrigin: WEB_ORIGIN,
  electron: desktopPackage.devDependencies.electron,
  googleClientConfigured: Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID),
  automaticSubmission: false,
  automaticUpdates: false,
  codeSigned: false,
};
await writeFile(join(stage, "build-info.json"), JSON.stringify(info, null, 2));
const artifactName = `Jobis-Web-Preview-${VERSION}-${revision.slice(0, 8)}-x64.exe`;
await packageApp({
  projectDir: stage,
  targets: Platform.WINDOWS.createTarget(["portable"], Arch.x64),
  publish: "never",
  config: {
    extends: null,
    appId: "io.jobis.web.preview",
    productName: PRODUCT_NAME,
    electronVersion: desktopPackage.devDependencies.electron,
    electronDist: join(desktop, "node_modules/electron/dist"),
    directories: { output },
    files: [
      "main.cjs",
      "preload.cjs",
      "web/**/*",
      "build-info.json",
      "package.json",
    ],
    asar: true,
    npmRebuild: false,
    win: { target: "portable", signAndEditExecutable: false },
    portable: { artifactName },
  },
});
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
      version: VERSION,
      downloadUrl: `${WEB_ORIGIN}/downloads/web-preview/${artifactName}`,
      bytes: report.bytes,
      sha256: report.sha256,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify(report, null, 2));
