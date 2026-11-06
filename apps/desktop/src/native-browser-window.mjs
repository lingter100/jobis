import { spawn } from 'node:child_process';
import path from 'node:path';

/** 이 작업이 생성한 Chromium 프로세스의 단일 최상위 창만 제어한다. 다른 앱·입력 장치에는 접근하지 않는다. */
export async function createNativeBrowserWindow(processId) {
  if (process.platform !== 'win32' || !Number.isSafeInteger(processId) || processId < 1 || processId > 0xffffffff)
    throw Error('PC_INTERACTION_NATIVE_UNAVAILABLE');
  const source = String.raw`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Text;
using System.Runtime.InteropServices;
public static class JobisOwnBrowserWindow {
  public delegate bool Callback(IntPtr h,IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Callback cb,IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h,StringBuilder text,int size);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool EnableWindow(IntPtr h,bool enabled);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int state);
  public static bool Own(IntPtr h,uint pid) { uint actual;GetWindowThreadProcessId(h,out actual);var name=new StringBuilder(128);GetClassName(h,name,128);return IsWindow(h)&&actual==pid&&name.ToString()=="Chrome_WidgetWin_1"; }
  public static long[] Find(uint pid) {var rows=new List<long>();EnumWindows((h,p)=>{if(Own(h,pid))rows.Add(h.ToInt64());return true;},IntPtr.Zero);return rows.ToArray();}
}
'@
[uint32]$taskBrowserPid=${processId}
[Int64]$taskOwnedHandle=0
[Console]::WriteLine('{"ready":true}')
while($null -ne ($taskLine=[Console]::ReadLine())) {
  $taskId=0
  try {
    $taskRequest=$taskLine | ConvertFrom-Json
    $taskId=[int]$taskRequest.id
    if($taskId -lt 1 -or $taskRequest.operation -notin @('hide','show','status')){throw 'INVALID'}
    if($taskOwnedHandle -eq 0){$taskMatches=@([JobisOwnBrowserWindow]::Find($taskBrowserPid));if($taskMatches.Count -ne 1){throw 'AMBIGUOUS'};$taskOwnedHandle=$taskMatches[0]}
    $taskWindow=[IntPtr]::new($taskOwnedHandle)
    if(-not [JobisOwnBrowserWindow]::Own($taskWindow,$taskBrowserPid)){throw 'CLOSED'}
    if($taskRequest.operation -eq 'hide'){
      [void][JobisOwnBrowserWindow]::EnableWindow($taskWindow,$false)
      [void][JobisOwnBrowserWindow]::ShowWindow($taskWindow,0)
      $taskWait=[System.Diagnostics.Stopwatch]::StartNew()
      while([JobisOwnBrowserWindow]::GetForegroundWindow() -eq $taskWindow -and $taskWait.ElapsedMilliseconds -lt 1000){Start-Sleep -Milliseconds 10}
      if([JobisOwnBrowserWindow]::GetForegroundWindow() -eq $taskWindow){throw 'FOREGROUND_NOT_RELEASED'}
    }
    if($taskRequest.operation -eq 'show'){[void][JobisOwnBrowserWindow]::EnableWindow($taskWindow,$true);[void][JobisOwnBrowserWindow]::ShowWindow($taskWindow,5);[void][JobisOwnBrowserWindow]::SetForegroundWindow($taskWindow)}
    [Console]::WriteLine((@{id=$taskId;visible=[JobisOwnBrowserWindow]::IsWindowVisible($taskWindow);enabled=[JobisOwnBrowserWindow]::IsWindowEnabled($taskWindow)} | ConvertTo-Json -Compress))
  } catch {$taskError=if($_.Exception.Message -eq 'FOREGROUND_NOT_RELEASED'){'PC_INTERACTION_RETURN_FROM_APP_REQUIRED'}else{'PC_INTERACTION_NATIVE_UNAVAILABLE'};[Console]::WriteLine((@{id=$taskId;error=$taskError} | ConvertTo-Json -Compress))}
}`;
  const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(executable, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const pending = new Map();let sequence = 0, buffer = '', closed = false, ready;
  const initialized = new Promise((resolve, reject) => { ready = {resolve,reject}; });
  const fail = () => { closed=true;ready.reject(Error('PC_INTERACTION_NATIVE_UNAVAILABLE'));
    for(const item of pending.values()){clearTimeout(item.timer);item.reject(Error('PC_INTERACTION_NATIVE_UNAVAILABLE'));}pending.clear(); };
  const startup=setTimeout(()=>{fail();child.kill();},5000);
  child.on('error',fail);child.on('exit',fail);
  child.stdin.on('error',fail);
  child.stdout.on('data', bytes => {
    buffer+=bytes.toString('utf8');if(buffer.length>16384){fail();child.kill();return;}
    for(;;){const newline=buffer.indexOf('\n');if(newline<0)break;const line=buffer.slice(0,newline).trim();buffer=buffer.slice(newline+1);
      let value;try{value=JSON.parse(line);}catch{fail();child.kill();return;}
      if(value.ready===true){clearTimeout(startup);ready.resolve();continue;}
      const item=pending.get(value.id);if(!item)continue;pending.delete(value.id);clearTimeout(item.timer);
      if(value.error||typeof value.visible!=='boolean'||typeof value.enabled!=='boolean')item.reject(Error(value.error==='PC_INTERACTION_RETURN_FROM_APP_REQUIRED'?value.error:'PC_INTERACTION_NATIVE_UNAVAILABLE'));
      else item.resolve({visible:value.visible,enabled:value.enabled});
    }
  });
  try{await initialized;}catch(error){clearTimeout(startup);child.kill();throw error;}
  return {
    async command(operation){
      if(closed||!['hide','show','status'].includes(operation))throw Error('PC_INTERACTION_NATIVE_UNAVAILABLE');
      const id=++sequence;
      return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('PC_INTERACTION_NATIVE_UNAVAILABLE'));},5000);
        pending.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({id,operation})+'\n',error=>{if(error){clearTimeout(timer);pending.delete(id);reject(Error('PC_INTERACTION_NATIVE_UNAVAILABLE'));}});});
    },
    close(){if(closed)return;closed=true;child.stdin.end();const timer=setTimeout(()=>child.kill(),1000);timer.unref();},
  };
}
