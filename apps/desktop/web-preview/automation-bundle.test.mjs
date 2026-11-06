import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// CI에서는 prepare.sh가 추출한 디렉터리에서 실행된다. 개발 checkout에만 있는
// 소스에 기대지 않고 실제 배포 진입점의 전체 의존성이 묶이는지 검사한다.
test("배포 웹 앱에 자동지원 IPC와 현재 PC 실행기를 함께 묶는다", async () => {
  const source = dirname(fileURLToPath(import.meta.url));
  const result = await build({
    absWorkingDir: resolve(source, "../../.."),
    entryPoints: [join(source, "main.mjs"), join(source, "preload.mjs")],
    outdir: join(source, ".bundle-check"),
    outExtension: { ".js": ".cjs" },
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    define: { __JOBIS_DESKTOP_VERSION__: JSON.stringify("0.1.0-preview.1") },
    external: ["electron", "playwright"],
    write: false,
    metafile: true,
  });
  const inputs = Object.keys(result.metafile.inputs).map((name) => name.replaceAll("\\", "/"));
  for (const dependency of [
    "apps/desktop/web-preview/automation-host.mjs",
    "apps/desktop/web-preview/automation-ipc.mjs",
    "apps/desktop/src/pc-agent.ts",
    "apps/desktop/src/generic-action-runner.mjs",
    "apps/desktop/src/generic-question-runner.mjs",
    "apps/desktop/src/automation-preview.mjs",
    "apps/desktop/src/automation-interaction.mjs",
    "apps/desktop/src/interactive-browser-window.mjs",
    "apps/desktop/src/generic-fairy-protocol.mjs",
    "services/runner/src/question-adapters.ts",
    "services/runner/src/security.ts",
    "services/runner/src/proxy.ts",
  ]) assert.ok(inputs.some((name) => name.endsWith(dependency)), dependency);
  const preload = result.outputFiles.find((file) => file.path.endsWith("preload.cjs"));
  assert.match(preload.text, /jobisAutomation/);
  assert.match(preload.text, /resumeGeneric/);
  assert.match(preload.text, /previewStatus/);
  assert.match(preload.text, /previewCapture/);
  assert.match(preload.text, /interactionStatus/);
  assert.match(preload.text, /takeControl/);
  assert.match(preload.text, /returnControl/);
});
