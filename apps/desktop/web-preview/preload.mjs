import { contextBridge } from "electron";
import { VERSION, WEB_ORIGIN } from "./settings.mjs";

// 화면 분기용 정보만 제공한다. Node·파일·명령 실행 또는 IPC 권한을 노출하지 않는다.
if (process.isMainFrame && window.location.origin === WEB_ORIGIN) {
  contextBridge.exposeInMainWorld("jobisDesktop", {
    isDesktop: true,
    version: VERSION,
  });
}
