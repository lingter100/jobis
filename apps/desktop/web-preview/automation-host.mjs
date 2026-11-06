import { app, ipcMain, safeStorage } from "electron";
import { dirname, join } from "node:path";
import { readdir, access, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { PcAgent } from "../src/pc-agent.ts";
import { ProtectedStore } from "../src/protected-store.mjs";
import { osCrypto } from "../src/os-crypto.ts";
import { registerAutomationIpc } from "./automation-ipc.mjs";
import { WEB_ORIGIN } from "./settings.mjs";

export async function startAutomationHost(window, webSession, ensureSession) {
  let agent = null, failure = null;
  const activeOwner = async () => {
    await ensureSession();
    const response = await webSession.fetch(WEB_ORIGIN + "/api/v1/auth/me", {
      bypassCustomProtocolHandlers: true, redirect: "error", credentials: "include",
      signal: AbortSignal.timeout(8000), cache: "no-store",
    });
    if (!response.ok) return null;
    const member = await response.json();
    return Number.isSafeInteger(member.id) && member.id > 0 && member.role === "USER" &&
      !member.passwordChangeRequired ? String(member.id) : null;
  };
  const unregister = registerAutomationIpc({ipcMain, window, origin: WEB_ORIGIN,
    getAgent: () => agent, getFailure: () => failure,
    requireLogin: async () => {if (!await activeOwner()) throw new Error("PC_APP_SIGNIN_REQUIRED");},
    readInputJob:async id=>{
      const response=await webSession.fetch(WEB_ORIGIN+'/api/v1/automation-input/jobs/'+id,{bypassCustomProtocolHandlers:true,redirect:'error',credentials:'include',signal:AbortSignal.timeout(8000),cache:'no-store'});
      if(!response.ok)throw Error('PC_DRAFT_RECOVERY_INVALID');return response.json();
    },
  });
  try {
    if (process.platform !== "win32" || !await safeStorage.isAsyncEncryptionAvailable())
      throw new Error("OS_PROTECTION_UNAVAILABLE");
    const root = join(process.resourcesPath, "automation-browser");
    const require = createRequire(join(app.getAppPath(), "package.json"));
    const registry = JSON.parse(await readFile(join(dirname(require.resolve("playwright-core/package.json")), "browsers.json"), "utf8"));
    const revision = registry.browsers.find(b => b.name === "chromium")?.revision;
    if (!revision || !(await readdir(root)).includes("chromium-" + revision)) throw new Error("BROWSER_NOT_READY");
    const executable = join(root, "chromium-" + revision, "chrome-win64", "chrome.exe");
    await access(executable);
    const store = new ProtectedStore(join(app.getPath("userData"), "automation-protected"), osCrypto(safeStorage));
    agent = new PcAgent(store, () => {}, executable, activeOwner);
    await agent.start();
  } catch {
    failure = "자동화 실행 준비를 마치지 못했어요. 최신 앱을 다시 내려받아 주세요.";
  }
  return {stop: async () => {unregister(); await agent?.stop();}};
}
