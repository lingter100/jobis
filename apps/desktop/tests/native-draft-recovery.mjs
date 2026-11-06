// 실제 Electron 프로세스 두 개와 Windows 보호 저장소를 사용한다. 중앙 응답만 로컬 모의 서버다.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { _electron } from "playwright";

const directory = await mkdtemp(join(tmpdir(), "jobis-native-receipt-"));
const bundle = resolve(".test-build/native-receipt.cjs");
await build({ stdin: { contents: `export {PcAgent} from './src/pc-agent.ts';
  export {ProtectedStore} from './src/protected-store.mjs';
  export {osCrypto} from './src/os-crypto.ts';
  export {AgentClient} from './src/agent-client.mjs';
  export {DraftJobClient} from './src/draft-job-client.mjs';`, resolveDir: resolve(".") },
  outfile: bundle, bundle: true, platform: "node", format: "cjs", target: "node24", external: ["playwright"] });
const entry = join(directory, "main.cjs");
await writeFile(entry, `const {app,BrowserWindow}=require('electron');
globalThis.testModules=require(${JSON.stringify(bundle)});
app.setPath('userData',${JSON.stringify(join(directory, "electron"))});
app.whenReady().then(()=>{const window=new BrowserWindow({show:false});window.loadURL('about:blank');});`);
const device = {ownerId:"100",deviceId:randomUUID(),credential:"synthetic-device-only",
  expiresAt:new Date(Date.now()+3600000).toISOString()};
const result = {status:"saved_reference_verified",reason:null,writeAttempted:true,fieldsVerified:3,
  approvalSha256:"a".repeat(64),manifestSha256:"b".repeat(64),submissionAuthorized:false};
const row = {schema:"live-draft-job.v1",id:randomUUID(),inputJobId:randomUUID(),...device,
  phase:"receipt_pending",at:Date.now(),approvalSha256:result.approvalSha256,
  consumeToken:"c".repeat(64),result};
delete row.credential;
const key = "live-draft-"+row.inputJobId, calls = [];
const server = createServer(async (request,response) => {
  let text="";for await(const chunk of request)text+=chunk;
  calls.push({path:request.url,method:request.method,body:text?JSON.parse(text):null});
  response.setHeader("Content-Type","application/json");
  if(request.headers.authorization !== "Bearer "+device.credential){response.writeHead(401).end('{}');return;}
  const base="/api/v1/pc-question-agent/devices/"+device.deviceId;
  if(request.url===base && request.method==="GET")
    response.end(JSON.stringify({state:"active",ownerId:device.ownerId,expiresAt:device.expiresAt}));
  else if(request.url===base+"/input/drafts/"+row.id+"/result" && request.method==="POST")
    response.end(JSON.stringify({id:row.id,ownerId:device.ownerId,deviceId:device.deviceId,state:result.status,result}));
  else response.writeHead(500).end('{"code":"UNEXPECTED_OPERATION"}');
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let electron;
try {
  electron=await _electron.launch({args:[entry],timeout:30000});await electron.firstWindow();
  const first=await electron.evaluate(async ({safeStorage,BrowserWindow},{bundle,directory,device,key,row})=>{
    const {ProtectedStore,osCrypto}=globalThis.testModules;
    const store=new ProtectedStore(directory,osCrypto(safeStorage));
    await store.write("device",device);await store.write(key,row);
    return {pid:process.pid,protected:await safeStorage.isAsyncEncryptionAvailable(),
      visible:BrowserWindow.getAllWindows().some(window=>window.isVisible())};
  },{bundle,directory,device,key,row});
  assert.equal(first.protected,true);assert.equal(first.visible,false);
  const encrypted=await readFile(join(directory,key+".enc"));
  assert.equal(encrypted.includes(Buffer.from(row.consumeToken)),false);
  await electron.close();electron=null;
  electron=await _electron.launch({args:[entry],timeout:30000});await electron.firstWindow();
  const second=await electron.evaluate(async ({safeStorage,BrowserWindow},{bundle,directory,key,origin})=>{
    const {PcAgent,ProtectedStore,osCrypto,AgentClient,DraftJobClient}=globalThis.testModules;
    const store=new ProtectedStore(directory,osCrypto(safeStorage));
    const agent=new PcAgent(store,()=>{},"NO_BROWSER_ALLOWED",async()=>"100");
    agent.device=await store.read("device");
    agent.client=new AgentClient("https://k15b103.p.ssafy.io:28443",(url,options)=>fetch(origin+new URL(url).pathname,options));
    agent.drafts=new DraftJobClient(agent.client);
    agent.inputJobs={claim:async()=>{throw Error("NEW_INPUT_NOT_ALLOWED");}};
    try {await agent.cycle();return {pid:process.pid,status:agent.status().state,journal:await store.read(key),
      browserOpened:agent.browser!==null,visible:BrowserWindow.getAllWindows().some(window=>window.isVisible())};}
    finally {await agent.stop();}
  },{bundle,directory,key,origin:"http://127.0.0.1:"+server.address().port});
  assert.notEqual(first.pid,second.pid);assert.equal(second.status,result.status);
  assert.equal(second.journal.phase,"finished");assert.equal(second.journal.consumeToken,undefined);
  assert.equal(second.browserOpened,false);assert.equal(second.visible,false);
  assert.equal(calls.length,2);assert.deepEqual(calls[1].body,{...result,consumeToken:row.consumeToken});
  assert.equal(calls.filter(call=>call.method==="POST").length,1);
  console.log(JSON.stringify({nativeWindowsEncryption:true,separateElectronProcesses:true,receiptRecovered:true,
    resultPosts:1,siteWrites:0,newApprovalConsumption:0,browserOpened:false,foregroundWindows:0,
    credentialRemoved:true,centralServer:"local_mock",realSiteRun:false}));
} finally {await electron?.close();await new Promise(resolve=>server.close(resolve));}
