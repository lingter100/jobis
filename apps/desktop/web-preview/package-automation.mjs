import { cp, mkdir, readFile, access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

// Windows 앱은 Windows용 브라우저를 포함한다. 사용자 PC에서 다운로드/설치를 수행하지 않는다.
export async function packageAutomation(desktop, stage) {
  const require = createRequire(join(desktop, "package.json"));
  const coreRoot = dirname(require.resolve("playwright-core/package.json"));
  const registry = JSON.parse(await readFile(join(coreRoot, "browsers.json"), "utf8"));
  const revision = registry.browsers.find(b => b.name === "chromium")?.revision;
  if (!/^\d+$/.test(revision || "")) throw new Error("AUTOMATION_BROWSER_REVISION_INVALID");
  const root = process.env.JOBIS_DESKTOP_BROWSER_DIR
    ? resolve(process.env.JOBIS_DESKTOP_BROWSER_DIR) : join(desktop, "browser");
  const folder = "chromium-" + revision;
  const browser = join(root, folder);
  try {await access(join(browser, "chrome-win64", "chrome.exe"));}
  catch {
    if (process.env.JOBIS_DESKTOP_BROWSER_DIR) throw new Error("AUTOMATION_BROWSER_MISSING");
    execFileSync(process.execPath, [join(coreRoot, "cli.js"), "install", "chromium", "--no-shell"], {
      stdio: "inherit", windowsHide: true,
      env: {...process.env, PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: "win64", PLAYWRIGHT_BROWSERS_PATH: root},
    });
  }
  await access(join(browser, "chrome-win64", "chrome.exe"));
  await mkdir(join(stage, "node_modules"), {recursive: true});
  const dependencies = {};
  for (const name of ["playwright", "playwright-core"]) {
    const packageRoot = dirname(require.resolve(name + "/package.json"));
    const metadata = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8"));
    dependencies[name] = metadata.version;
    await cp(packageRoot, join(stage, "node_modules", name), {recursive: true});
  }
  return {dependencies, browser, folder, revision};
}
