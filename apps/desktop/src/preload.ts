import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("jobisPc",{
  status:()=>ipcRenderer.invoke("pc:status"),connect:()=>ipcRenderer.invoke("pc:connect"),
  open:()=>ipcRenderer.invoke("pc:open"),disconnect:()=>ipcRenderer.invoke("pc:disconnect"),
  quit:()=>ipcRenderer.invoke("pc:quit"),
  changed:(handler:()=>void)=>{ipcRenderer.on("pc:changed",handler);return()=>ipcRenderer.removeListener("pc:changed",handler);},
  error:(handler:(text:string)=>void)=>{const listener=(_event:unknown,text:string)=>handler(text);ipcRenderer.on("pc:error",listener);return()=>ipcRenderer.removeListener("pc:error",listener);},
});
