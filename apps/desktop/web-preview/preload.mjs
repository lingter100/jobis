import { contextBridge, ipcRenderer } from "electron";
import { VERSION, WEB_ORIGIN } from "./settings.mjs";

// 앱 표식과 별도로 제한된 자동화 연결 API만 제공한다.
if (process.isMainFrame && window.location.origin === WEB_ORIGIN) {
  contextBridge.exposeInMainWorld("jobisDesktop", {
    isDesktop: true,
    version: VERSION,
    startGoogleSignIn: () => ipcRenderer.invoke("jobis:auth:google:start"),
    cancelGoogleSignIn: () => ipcRenderer.invoke("jobis:auth:google:cancel"),
  });
  // SPA 이동 뒤에도 사용할 수 있게 등록한다. 매 호출의 현재 경로는 main에서 검사한다.
  contextBridge.exposeInMainWorld("jobisAutomation", {
    status: () => ipcRenderer.invoke("jobis:automation:status"),
    connect: () => ipcRenderer.invoke("jobis:automation:connect"),
    disconnect: () => ipcRenderer.invoke("jobis:automation:disconnect"),
    resumeDraft:jobId=>ipcRenderer.invoke('jobis:automation:resume-draft',jobId),
    recoverInterruptedDraft:jobId=>ipcRenderer.invoke('jobis:automation:recover-interrupted-draft',jobId),
    interruption:jobId=>ipcRenderer.invoke('jobis:automation:interruption',jobId),
    genericPause:jobId=>ipcRenderer.invoke('jobis:automation:generic-pause',jobId),
    resumeGeneric:jobId=>ipcRenderer.invoke('jobis:automation:resume-generic',jobId),
    previewStatus:()=>ipcRenderer.invoke('jobis:automation:preview-status'),
    previewCapture:request=>ipcRenderer.invoke('jobis:automation:preview-capture',request),
    interactionStatus:()=>ipcRenderer.invoke('jobis:automation:interaction-status'),
    takeControl:request=>ipcRenderer.invoke('jobis:automation:take-control',request),
    returnControl:request=>ipcRenderer.invoke('jobis:automation:return-control',request),
  });
  // 다람쥐 창은 확인 필요 알림만 받는다. 실행·입력 API는 노출하지 않는다.
  if (window.location.pathname.startsWith("/pet")) {
    contextBridge.exposeInMainWorld("jobisPet", {
      onNeedsInput: callback => {
        const listener = (_event, value) => callback(value);
        ipcRenderer.on("jobis:pet:needs-input", listener);
        ipcRenderer.send("jobis:pet:needs-input-ready");
        return () => ipcRenderer.off("jobis:pet:needs-input", listener);
      },
      provideInput: request => ipcRenderer.invoke("jobis:pet:provide-input", request),
    });
  }
}
