// 화면에는 제한된 연결·복구·기록 조회만 노출한다. 경로/스크립트/쿠키를 받지 않는다.
const PATHS = new Set(["/pc-connect", "/auto-apply"]);
const PREVIEW_PATHS = new Set([...PATHS, "/application-forms", "/jobs/view", "/cover-letters/write"]);
const CURRENT_DEVICE_PATHS = new Set([...PATHS, "/jobs", "/jobs/view", "/today/in-progress"]);
// 지원을 닫는 단추는 지원중 화면에 있다. 닫은 지원의 보관 화면 닫기는 그 화면에서도 받는다.
const CLOSE_PATHS = new Set([...PATHS, "/today", "/today/in-progress"]);
// 앱이 새 작업을 받을 수 있는지(보관 중인지)는 작업을 시작하는 화면들이 미리 확인한다. 상태 조회만 넓힌다.
const STATUS_PATHS = new Set([...PREVIEW_PATHS, ...CLOSE_PATHS, "/apply-run"]);
export function assertAutomationCaller(event, window, origin, args, paths = PATHS) {
  if (!window || event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame || args.length) {
    throw new Error("PC_IPC_REJECTED");
  }
  const url = new URL(event.senderFrame.url);
  if (url.origin !== origin || !paths.has(url.pathname.replace(/\/$/, "")))
    throw new Error("PC_IPC_REJECTED");
}

export function publicAutomationState(agent, failure = null) {
  if (failure) return {state: "unavailable", message: failure, connectionCode: "", ownerId: "", lastJob: "", deviceId: ""};
  const state = agent?.status() || {state: "starting", message: "자동화 연결을 준비하고 있어요."};
  // 실행기 내부 객체를 그대로 반환하지 않는다. 나중에 자격 필드가 추가돼도 노출되지 않는다.
  return Object.fromEntries(["state", "message", "connectionCode", "ownerId", "lastJob", "deviceId"].map(
    key => [key, typeof state[key] === "string" ? state[key] : ""],
  ));
}

export function registerAutomationIpc({ipcMain, window, origin, getAgent, getFailure, requireLogin,readInputJob}) {
  ipcMain.handle('jobis:automation:current-device',async(event,...args)=>{
    assertAutomationCaller(event,window,origin,args,CURRENT_DEVICE_PATHS);
    if(!getAgent()||getFailure())throw Error('PC_AUTOMATION_UNAVAILABLE');
    const owner=await requireLogin();
    if(typeof owner!=='string'||!/^\d+$/.test(owner))throw Error('PC_APP_SESSION_UNAVAILABLE');
    const identity=getAgent().currentDevice(owner);
    if(!identity)return null;
    if(identity.ownerId!==owner||typeof identity.deviceId!=='string'||!/^[a-f0-9-]{36}$/i.test(identity.deviceId))throw Error('PC_APP_SESSION_UNAVAILABLE');
    return {deviceId:identity.deviceId,ownerId:owner};
  });
  const handlers = {
    status: () => publicAutomationState(getAgent(), getFailure()),
    connect: async () => {await requireLogin(); await getAgent().connect(); return publicAutomationState(getAgent());},
    disconnect: async () => {await getAgent().disconnect(); return publicAutomationState(getAgent());},
  };
  for (const [name, run] of Object.entries(handlers)) {
    ipcMain.handle(`jobis:automation:${name}`, async (event, ...args) => {
      assertAutomationCaller(event, window, origin, args, name === "status" ? STATUS_PATHS : PATHS);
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
  for(const [channel,method] of [['generic-pause','readGenericPause'],['resume-generic','resumeGenericInput'],['close-generic','closeGenericPause']]){
    ipcMain.handle('jobis:automation:'+channel,async(event,...args)=>{
      assertAutomationCaller(event,window,origin,[],channel==='close-generic'?CLOSE_PATHS:PATHS);
      if(args.length!==1||typeof args[0]!=='string'||!/^[a-f0-9-]{36}$/.test(args[0])||!getAgent()||getFailure()||!readInputJob)throw Error('PC_IPC_REJECTED');
      await requireLogin();const job=await readInputJob(args[0]);if(job.id!==args[0]||job.executionMode!=='generic-action.v1')throw Error('PC_IPC_REJECTED');
      const result=await getAgent()[method](job);return channel==='generic-pause'?result:publicAutomationState(getAgent());
    });
  }
  for (const [channel, method] of [['preview-status', 'previewStatus'], ['preview-capture', 'previewCapture']]) {
    ipcMain.handle('jobis:automation:' + channel, async (event, ...args) => {
      assertAutomationCaller(event, window, origin, [], PREVIEW_PATHS);
      const agent = getAgent();
      if (!agent || getFailure() || typeof agent[method] !== 'function') throw Error('PC_PREVIEW_UNAVAILABLE');
      if (channel === 'preview-status' ? args.length !== 0 : args.length !== 1) throw Error('PC_IPC_REJECTED');
      if (channel === 'preview-capture') {
        const request = args[0];
        if (!request || typeof request !== 'object' || Object.keys(request).sort().join(',') !== 'jobId,previewId,revision' ||
            !/^[a-f0-9-]{36}$/i.test(request.jobId) || !/^[a-f0-9-]{36}$/i.test(request.previewId) || !Number.isSafeInteger(request.revision))
          throw Error('PC_IPC_REJECTED');
      }
      await requireLogin();
      return agent[method](...args);
    });
  }
  for (const [channel, method] of [['interaction-status', 'interactionStatus'], ['take-control', 'takeControl'], ['return-control', 'returnControl']]) {
    ipcMain.handle('jobis:automation:' + channel, async (event, ...args) => {
      assertAutomationCaller(event, window, origin, [], PREVIEW_PATHS);
      const agent = getAgent();
      if (!agent || getFailure() || typeof agent[method] !== 'function') throw Error('PC_INTERACTION_UNSUPPORTED');
      if (channel === 'interaction-status' ? args.length !== 0 : args.length !== 1) throw Error('PC_IPC_REJECTED');
      if (channel !== 'interaction-status') {
        const request = args[0], uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
        if (!request || typeof request !== 'object' || Object.keys(request).sort().join(',') !== 'controlId,jobId,revision' ||
            !uuid.test(request.jobId) || !uuid.test(request.controlId) || !Number.isSafeInteger(request.revision) || request.revision < 0)
          throw Error('PC_IPC_REJECTED');
      }
      await requireLogin();
      return agent[method](...args);
    });
  }
  return () => [...Object.keys(handlers),'current-device','resume-draft','interruption','recover-interrupted-draft','generic-pause','resume-generic','close-generic','preview-status','preview-capture','interaction-status','take-control','return-control'].forEach(name => ipcMain.removeHandler(`jobis:automation:${name}`));
}
