import { app, BrowserWindow, ipcMain, safeStorage, shell, Tray, Menu } from "electron";
import { join, resolve, sep } from "node:path";
import { readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { ProtectedStore } from "./protected-store.mjs";
import { PcAgent } from "./pc-agent.ts";
import { osCrypto } from "./os-crypto.ts";

app.setName("Jobis PC 개발");
// 네이티브 회귀는 사용자 연결/로그인 상태를 사용하지 않는 전용 임시 경로에서 실행한다.
const testPath=process.argv.find(v=>v.startsWith("--jobis-test-user-data="))?.split("=").slice(1).join("=");
if(testPath){const path=resolve(testPath),base=resolve(app.getPath("temp"))+sep;
  if(!path.toLowerCase().startsWith(base.toLowerCase())||!path.includes("jobis-native-173-"))throw new Error("PC_TEST_PATH_REJECTED");
  app.setPath("userData",path);}
let window:BrowserWindow|undefined,agent:PcAgent|undefined,tray:Tray|undefined,quitting=false,initialStateShown=false;
const uiPath=join(__dirname,"../ui/index.html");
if(!app.requestSingleInstanceLock())app.quit();
else {
  app.on("second-instance",()=>{window?.show();window?.focus();});
  app.whenReady().then(async()=>{
    window=new BrowserWindow({width:540,height:620,show:false,resizable:false,autoHideMenuBar:true,
      webPreferences:{preload:join(__dirname,"preload.cjs"),nodeIntegration:false,contextIsolation:true,sandbox:true}});
    window.webContents.setWindowOpenHandler(()=>({action:"deny"}));
    window.webContents.on("will-navigate",(event,url)=>{if(url!==pathToFileURL(uiPath).href)event.preventDefault();});
    window.webContents.session.setPermissionRequestHandler((_w,_p,callback)=>callback(false));
    window.on("close",event=>{if(!quitting){event.preventDefault();window?.hide();}});
    tray=new Tray(await app.getFileIcon(process.execPath,{size:"small"}));
    tray.setToolTip("Jobis PC · 문항 확인 대기");
    const show=()=>{window?.show();window?.focus();};
    tray.setContextMenu(Menu.buildFromTemplate([{label:"연결 상태 보기",click:show},{label:"앱 종료",click:()=>app.quit()}]));
    tray.on("click",show);
    const allowed=(event:Electron.IpcMainInvokeEvent)=>{
      if(event.sender!==window?.webContents||event.senderFrame!==window.webContents.mainFrame||event.senderFrame.url!==pathToFileURL(uiPath).href)throw new Error("PC_IPC_REJECTED");
    };
    const changed=()=>{if(window&&!window.isDestroyed()){
      const state=agent?.status().state;
      if(!initialStateShown&&state&&state!=="starting"){initialStateShown=true;if(["disconnected","pairing","storage_error"].includes(state))window.show();}
      tray?.setToolTip(state==="waiting_auth"?"Jobis PC · 채용 사이트 로그인 필요":"Jobis PC · 문항 확인 연결");
      window.webContents.send("pc:changed");}};
    ipcMain.handle("pc:status",event=>{allowed(event);return agent?.status()??{state:"starting",message:"PC 보호 기능을 준비하고 있어요."};});
    ipcMain.handle("pc:connect",async event=>{allowed(event);await agent?.connect();return true;});
    ipcMain.handle("pc:open",async event=>{allowed(event);if(agent)await shell.openExternal(agent.connectionUrl());return true;});
    ipcMain.handle("pc:disconnect",async event=>{allowed(event);await agent?.disconnect();return true;});
    ipcMain.handle("pc:quit",event=>{allowed(event);app.quit();return true;});
    await window.loadFile(uiPath);
    try {
      if(process.platform!=="win32"||!await safeStorage.isAsyncEncryptionAvailable())throw new Error("OS_PROTECTION_UNAVAILABLE");
      const store=new ProtectedStore(join(app.getPath("userData"),"protected"),osCrypto(safeStorage));
      const browserRoot=app.isPackaged?join(process.resourcesPath,"browser"):join(__dirname,"../browser");
      const folders=(await readdir(browserRoot)).filter(n=>/^chromium-\d+$/.test(n));
      if(folders.length!==1)throw new Error("BROWSER_NOT_READY");
      agent=new PcAgent(store,changed,join(browserRoot,folders[0],"chrome-win64","chrome.exe"));
      await agent.start();
    }catch{
      window.show();
      window.webContents.send("pc:error","보호 저장소 또는 전용 브라우저를 준비하지 못했습니다. 설치 파일을 확인해 주세요.");
    }
  });
  app.on("before-quit",event=>{if(quitting)return;event.preventDefault();quitting=true;void agent?.stop().finally(()=>app.quit());if(!agent)app.quit();});
}
