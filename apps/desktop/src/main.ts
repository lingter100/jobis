import { app, BrowserWindow, ipcMain, safeStorage, shell } from "electron";
import { join } from "node:path";
import { readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { ProtectedStore } from "./protected-store.mjs";
import { PcAgent } from "./pc-agent.ts";
import { osCrypto } from "./os-crypto.ts";

app.setName("Jobis PC 개발");
let window:BrowserWindow|undefined,agent:PcAgent|undefined,quitting=false;
const uiPath=join(__dirname,"../ui/index.html");
if(!app.requestSingleInstanceLock())app.quit();
else {
  app.on("second-instance",()=>{window?.show();window?.focus();});
  app.whenReady().then(async()=>{
    window=new BrowserWindow({width:540,height:570,resizable:false,autoHideMenuBar:true,
      webPreferences:{preload:join(__dirname,"preload.cjs"),nodeIntegration:false,contextIsolation:true,sandbox:true}});
    window.webContents.setWindowOpenHandler(()=>({action:"deny"}));
    window.webContents.on("will-navigate",(event,url)=>{if(url!==pathToFileURL(uiPath).href)event.preventDefault();});
    window.webContents.session.setPermissionRequestHandler((_w,_p,callback)=>callback(false));
    const allowed=(event:Electron.IpcMainInvokeEvent)=>{
      if(event.sender!==window?.webContents||event.senderFrame!==window.webContents.mainFrame||event.senderFrame.url!==pathToFileURL(uiPath).href)throw new Error("PC_IPC_REJECTED");
    };
    const changed=()=>{if(window&&!window.isDestroyed())window.webContents.send("pc:changed");};
    ipcMain.handle("pc:status",event=>{allowed(event);return agent?.status()??{state:"starting",message:"PC 보호 기능을 준비하고 있어요."};});
    ipcMain.handle("pc:connect",async event=>{allowed(event);await agent?.connect();return true;});
    ipcMain.handle("pc:open",async event=>{allowed(event);if(agent)await shell.openExternal(agent.connectionUrl());return true;});
    ipcMain.handle("pc:disconnect",async event=>{allowed(event);await agent?.disconnect();return true;});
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
      window.webContents.send("pc:error","보호 저장소 또는 전용 브라우저를 준비하지 못했습니다. 설치 파일을 확인해 주세요.");
    }
  });
  app.on("window-all-closed",()=>app.quit());
  app.on("before-quit",event=>{if(quitting)return;event.preventDefault();quitting=true;void agent?.stop().finally(()=>app.quit());if(!agent)app.quit();});
}
