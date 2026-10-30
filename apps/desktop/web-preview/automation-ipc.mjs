// 화면에는 아래 세 동작만 노출한다. 경로/스크립트/쿠키를 인자로 받지 않는다.
const PATHS = new Set(["/pc-connect", "/auto-apply"]);
export function assertAutomationCaller(event, window, origin, args) {
  if (!window || event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame || args.length) {
    throw new Error("PC_IPC_REJECTED");
  }
  const url = new URL(event.senderFrame.url);
  if (url.origin !== origin || !PATHS.has(url.pathname.replace(/\/$/, "")))
    throw new Error("PC_IPC_REJECTED");
}

export function publicAutomationState(agent, failure = null) {
  if (failure) return {state: "unavailable", message: failure, connectionCode: "", ownerId: "", lastJob: ""};
  const state = agent?.status() || {state: "starting", message: "자동화 연결을 준비하고 있어요."};
  // 실행기 내부 객체를 그대로 반환하지 않는다. 나중에 자격 필드가 추가돼도 노출되지 않는다.
  return Object.fromEntries(["state", "message", "connectionCode", "ownerId", "lastJob"].map(
    key => [key, typeof state[key] === "string" ? state[key] : ""],
  ));
}

export function registerAutomationIpc({ipcMain, window, origin, getAgent, getFailure, requireLogin}) {
  const handlers = {
    status: () => publicAutomationState(getAgent(), getFailure()),
    connect: async () => {await requireLogin(); await getAgent().connect(); return publicAutomationState(getAgent());},
    disconnect: async () => {await getAgent().disconnect(); return publicAutomationState(getAgent());},
  };
  for (const [name, run] of Object.entries(handlers)) {
    ipcMain.handle(`jobis:automation:${name}`, async (event, ...args) => {
      assertAutomationCaller(event, window, origin, args);
      if (name !== "status" && (!getAgent() || getFailure())) throw new Error("PC_AUTOMATION_UNAVAILABLE");
      return run();
    });
  }
  return () => Object.keys(handlers).forEach(name => ipcMain.removeHandler(`jobis:automation:${name}`));
}
