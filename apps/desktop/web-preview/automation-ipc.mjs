// 화면에는 제한된 연결·복구·기록 조회만 노출한다. 경로/스크립트/쿠키를 받지 않는다.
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

export function registerAutomationIpc({ipcMain, window, origin, getAgent, getFailure, requireLogin,readInputJob}) {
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
  ipcMain.handle('jobis:automation:resume-draft',async(event,...args)=>{
    assertAutomationCaller(event,window,origin,[]);
    if(args.length!==1||typeof args[0]!=='string'||!/^[a-f0-9-]{36}$/.test(args[0])||!getAgent()||getFailure()||!readInputJob)throw Error('PC_IPC_REJECTED');
    await requireLogin();const job=await readInputJob(args[0]);if(job.id!==args[0])throw Error('PC_IPC_REJECTED');
    await getAgent().resumeDraftPreparation(job);return publicAutomationState(getAgent());
  });
  ipcMain.handle('jobis:automation:interruption',async(event,...args)=>{
    assertAutomationCaller(event,window,origin,[]);
    if(args.length!==1||typeof args[0]!=='string'||!/^[a-f0-9-]{36}$/.test(args[0])||!getAgent()||getFailure()||!readInputJob)throw Error('PC_IPC_REJECTED');
    await requireLogin();const job=await readInputJob(args[0]);if(job.id!==args[0])throw Error('PC_IPC_REJECTED');
    return getAgent().readInterruptedInput(job);
  });
  ipcMain.handle('jobis:automation:recover-interrupted-draft',async(event,...args)=>{
    assertAutomationCaller(event,window,origin,[]);
    if(args.length!==1||typeof args[0]!=='string'||!/^[a-f0-9-]{36}$/.test(args[0])||!getAgent()||getFailure()||!readInputJob)throw Error('PC_IPC_REJECTED');
    await requireLogin();const job=await readInputJob(args[0]);if(job.id!==args[0])throw Error('PC_IPC_REJECTED');
    await getAgent().recoverInterruptedDraft(job);return publicAutomationState(getAgent());
  });
  for(const [channel,method] of [['generic-pause','readGenericPause'],['resume-generic','resumeGenericInput']]){
    ipcMain.handle('jobis:automation:'+channel,async(event,...args)=>{
      assertAutomationCaller(event,window,origin,[]);
      if(args.length!==1||typeof args[0]!=='string'||!/^[a-f0-9-]{36}$/.test(args[0])||!getAgent()||getFailure()||!readInputJob)throw Error('PC_IPC_REJECTED');
      await requireLogin();const job=await readInputJob(args[0]);if(job.id!==args[0]||job.executionMode!=='generic-action.v1')throw Error('PC_IPC_REJECTED');
      const result=await getAgent()[method](job);return channel==='generic-pause'?result:publicAutomationState(getAgent());
    });
  }
  return () => [...Object.keys(handlers),'resume-draft','interruption','recover-interrupted-draft','generic-pause','resume-generic'].forEach(name => ipcMain.removeHandler(`jobis:automation:${name}`));
}
