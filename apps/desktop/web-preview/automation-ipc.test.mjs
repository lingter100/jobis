import assert from "node:assert/strict";
import test from "node:test";
import {assertAutomationCaller, publicAutomationState, registerAutomationIpc} from "./automation-ipc.mjs";
const origin = "https://jobis.example.test";
function fixture() {
  const frame = {url: origin + "/auto-apply/"};
  const window = {webContents: {mainFrame: frame}};
  return {window, event: {sender: window.webContents, senderFrame: frame}};
}

test('현재 앱 식별은 본인 로그인과 허용된 최상위 화면만 허용하고 식별자만 반환한다',async()=>{
  const {window,event}=fixture(),handlers=new Map(),id='22222222-2222-4222-8222-222222222222';let signedIn=false,owner='1',reads=0,stale=false;
  const stop=registerAutomationIpc({ipcMain:{handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)},window,origin,getFailure:()=>null,
    requireLogin:async()=>{if(!signedIn)throw Error('LOGIN_REQUIRED');return owner;},
    getAgent:()=>({currentDevice:expected=>{reads++;return expected==='1'||stale?{deviceId:id,ownerId:'1',credential:'private'}:null;}})});
  const read=handlers.get('jobis:automation:current-device');assert.equal(typeof read,'function');
  await assert.rejects(()=>read(event));assert.equal(reads,0);signedIn=true;
  for(const path of ['/auto-apply/','/jobs/','/jobs/view/','/today/in-progress/']){
    event.senderFrame.url=origin+path;assert.deepEqual(await read(event),{deviceId:id,ownerId:'1'});
  }
  const before=reads;
  for(const invalid of [{...event,senderFrame:{...event.senderFrame}},{...event,sender:{}}])await assert.rejects(()=>read(invalid));
  await assert.rejects(()=>read(event,'extra'));event.senderFrame.url=origin+'/cover-letters/';await assert.rejects(()=>read(event));assert.equal(reads,before);
  event.senderFrame.url=origin+'/jobs/';await assert.rejects(()=>handlers.get('jobis:automation:connect')(event));
  owner='2';assert.equal(await read(event),null);stale=true;await assert.rejects(()=>read(event));stop();assert.equal(handlers.size,0);
});
test("허용된 앱 최상위 화면의 인자 없는 요청만 허용", () => {
  const {window, event} = fixture();
  assert.doesNotThrow(() => assertAutomationCaller(event, window, origin, []));
  for (const url of [origin + "/", origin + "/auto-apply/evil", "https://evil.example/auto-apply/", "file:///auto-apply/"]) {
    event.senderFrame.url = url;
    assert.throws(() => assertAutomationCaller(event, window, origin, []));
  }
});
test("같은 출처라도 iframe·다른 창·추가 인자는 거부", () => {
  const {window, event} = fixture();
  assert.throws(() => assertAutomationCaller({...event, senderFrame: {...event.senderFrame}}, window, origin, []));
  assert.throws(() => assertAutomationCaller({...event, sender: {}}, window, origin, []));
  assert.throws(() => assertAutomationCaller(event, window, origin, ["path"]));
});
test("내부 자격과 세션은 공개 상태에서 제외", () => {
  const result = publicAutomationState({status: () => ({state: "ready", credential: "secret", storageState: {cookies: ["private"]}})});
  assert.deepEqual(Object.keys(result), ["state", "message", "connectionCode", "ownerId", "lastJob", "deviceId"]);
  assert.equal(JSON.stringify(result).includes("secret"), false);
});
test("기기 연결은 서버 로그인 확인 뒤에만 실행하고 종료 시 처리기 해제", async () => {
  const {window, event} = fixture(), handlers = new Map(); let loggedIn = false, connected = 0;
  const ipcMain = {handle: (key, fn) => handlers.set(key, fn), removeHandler: key => handlers.delete(key)};
  const stop = registerAutomationIpc({ipcMain, window, origin, getFailure: () => null,
    getAgent: () => ({status: () => ({state: "ready"}), connect: async () => connected++}),
    requireLogin: async () => {if (!loggedIn) throw new Error("LOGIN_REQUIRED");}});
  await assert.rejects(() => handlers.get("jobis:automation:connect")(event)); assert.equal(connected, 0);
  loggedIn = true; await handlers.get("jobis:automation:connect")(event); assert.equal(connected, 1);
  stop(); assert.equal(handlers.size, 0);
});
test('저장 준비 복구는 작업 ID만 받고 중앙에서 읽은 소유 작업으로 실행한다',async()=>{
 const {window,event}=fixture(),handlers=new Map(),id='11111111-1111-4111-8111-111111111111';let calls=0,reads=0;
 const job={id,ownerId:'1',state:'input_verified'};
 const stop=registerAutomationIpc({ipcMain:{handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)},window,origin,getFailure:()=>null,
  getAgent:()=>({status:()=>({state:'ready'}),resumeDraftPreparation:async value=>{assert.equal(value,job);calls++;}}),requireLogin:async()=>{},readInputJob:async key=>{assert.equal(key,id);reads++;return job;}});
 const run=handlers.get('jobis:automation:resume-draft');
 for(const args of [[],[id,'https://evil.test'],[{id}],['file:///secret']])await assert.rejects(()=>run(event,...args));
 assert.equal(reads,0);await run(event,id);assert.equal(calls,1);assert.equal(reads,1);
 await assert.rejects(()=>run({...event,senderFrame:{...event.senderFrame}},id));assert.equal(calls,1);stop();assert.equal(handlers.size,0);
});

test('중단 기록은 로그인·중앙 작업 확인 뒤 읽기만 하며 임의 경로를 받지 않는다',async()=>{
 const {window,event}=fixture(),handlers=new Map(),id='11111111-1111-4111-8111-111111111111';let loggedIn=false,reads=0;
 const job={id,ownerId:'1',state:'needs_review'},result={confirmedFieldCount:7,persistence:'unverified'};
 const stop=registerAutomationIpc({ipcMain:{handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)},window,origin,getFailure:()=>null,
  getAgent:()=>({readInterruptedInput:async value=>{assert.equal(value,job);reads++;return result;}}),
  requireLogin:async()=>{if(!loggedIn)throw Error('LOGIN_REQUIRED');},readInputJob:async key=>{assert.equal(key,id);return job;}});
 const run=handlers.get('jobis:automation:interruption');await assert.rejects(()=>run(event,id),/LOGIN_REQUIRED/);assert.equal(reads,0);
 loggedIn=true;for(const args of [[],['file:///private'],[id,{}]])await assert.rejects(()=>run(event,...args));assert.equal(reads,0);
 assert.equal(await run(event,id),result);assert.equal(reads,1);
 await assert.rejects(()=>run({...event,senderFrame:{...event.senderFrame}},id));assert.equal(reads,1);stop();assert.equal(handlers.size,0);
});

test('중단 복구는 로그인한 앱의 중앙 작업만 넘기며 외부 프레임·임의 값은 거부한다',async()=>{
 const {window,event}=fixture(),handlers=new Map(),id='11111111-1111-4111-8111-111111111111';let loggedIn=false,calls=0;
 const job={id,ownerId:'1',state:'needs_review'};
 const stop=registerAutomationIpc({ipcMain:{handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)},window,origin,getFailure:()=>null,
  getAgent:()=>({status:()=>({state:'ready'}),recoverInterruptedDraft:async value=>{assert.equal(value,job);calls++;}}),
  requireLogin:async()=>{if(!loggedIn)throw Error('LOGIN_REQUIRED');},readInputJob:async key=>{assert.equal(key,id);return job;}});
 const run=handlers.get('jobis:automation:recover-interrupted-draft');await assert.rejects(()=>run(event,id),/LOGIN_REQUIRED/);
 loggedIn=true;for(const args of [[],['file:///secret'],[id,{text:'unapproved'}]])await assert.rejects(()=>run(event,...args));
 await assert.rejects(()=>run({...event,senderFrame:{...event.senderFrame}},id));assert.equal(calls,0);
 await run(event,id);assert.equal(calls,1);stop();assert.equal(handlers.size,0);
});

test('범용 미저장 재개는 같은 앱의 중앙 작업만 받고 임의 값·외부 프레임은 거부한다',async()=>{
 const {window,event}=fixture(),handlers=new Map(),id='11111111-1111-4111-8111-111111111111';let loggedIn=false,reads=0,resumes=0,closes=0;
 const job={id,ownerId:'1',state:'needs_review',executionMode:'generic-action.v1'};
 const stop=registerAutomationIpc({ipcMain:{handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)},window,origin,getFailure:()=>null,
  getAgent:()=>({status:()=>({state:'paused_unsaved'}),readGenericPause:async value=>{assert.equal(value,job);reads++;return{available:true};},
   resumeGenericInput:async value=>{assert.equal(value,job);resumes++;},closeGenericPause:async value=>{assert.equal(value,job);closes++;return{closed:true};}}),
  requireLogin:async()=>{if(!loggedIn)throw Error('LOGIN_REQUIRED');},readInputJob:async key=>{assert.equal(key,id);return job;}});
 const read=handlers.get('jobis:automation:generic-pause'),resume=handlers.get('jobis:automation:resume-generic');
 await assert.rejects(()=>resume(event,id),/LOGIN_REQUIRED/);loggedIn=true;
 for(const args of [[],['file:///private'],[id,{replay:true}]])await assert.rejects(()=>resume(event,...args));
 await assert.rejects(()=>read({...event,senderFrame:{...event.senderFrame}},id));
 assert.deepEqual(await read(event,id),{available:true});assert.equal(reads,1);assert.equal(resumes,0);
 assert.equal((await resume(event,id)).state,'paused_unsaved');assert.equal(resumes,1);
 // 닫은 지원의 보관 화면 닫기도 같은 검사를 거친다.
 const closeHeld=handlers.get('jobis:automation:close-generic');
 for(const args of [[],['file:///private'],[id,{replay:true}]])await assert.rejects(()=>closeHeld(event,...args));
 assert.equal((await closeHeld(event,id)).state,'paused_unsaved');assert.equal(closes,1);
 // 닫기 단추가 있는 지원중 화면에서는 닫기와 상태 조회만 받고, 재개 같은 다른 요청은 받지 않는다.
 event.senderFrame.url=origin+'/today/in-progress/';
 assert.equal((await closeHeld(event,id)).state,'paused_unsaved');assert.equal(closes,2);
 await assert.rejects(()=>resume(event,id),/PC_IPC_REJECTED/);await assert.rejects(()=>read(event,id),/PC_IPC_REJECTED/);
 const status=handlers.get('jobis:automation:status');
 assert.equal((await status(event)).state,'paused_unsaved');
 // 작업을 시작하는 화면은 상태만 조회할 수 있다.
 event.senderFrame.url=origin+'/apply-run/';
 assert.equal((await status(event)).state,'paused_unsaved');await assert.rejects(()=>closeHeld(event,id),/PC_IPC_REJECTED/);
 event.senderFrame.url=origin+'/jobs/';await assert.rejects(async()=>status(event),/PC_IPC_REJECTED/);
 stop();assert.equal(handlers.size,0);
});

test('작업 화면은 허용된 앱 최상위 경로와 로그인에서만 읽고 임의 URL·파일·스크립트를 받지 않는다', async () => {
 const {window,event}=fixture(),handlers=new Map();let loggedIn=false,captures=0;
 const id='11111111-1111-4111-8111-111111111111', request={jobId:id,previewId:id,revision:0};
 const stop=registerAutomationIpc({ipcMain:{handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)},window,origin,getFailure:()=>null,
  getAgent:()=>({previewStatus:async()=>({available:false}),previewCapture:async value=>{assert.deepEqual(value,request);captures++;return {available:true};}}),
  requireLogin:async()=>{if(!loggedIn)throw Error('LOGIN_REQUIRED');}});
 const status=handlers.get('jobis:automation:preview-status'),capture=handlers.get('jobis:automation:preview-capture');
 await assert.rejects(()=>status(event),/LOGIN_REQUIRED/); loggedIn=true;
 for(const path of ['/auto-apply/','/application-forms/','/jobs/view/','/cover-letters/write/']){
  event.senderFrame.url=origin+path;assert.deepEqual(await status(event),{available:false});
 }
 await capture(event,request);assert.equal(captures,1);
 for(const args of [[],[request,'extra'],[{...request,path:'secret.png'}],[{...request,url:'https://evil.test'}],[{...request,revision:'0'}]])await assert.rejects(()=>capture(event,...args));
 await assert.rejects(()=>capture({...event,senderFrame:{...event.senderFrame}},request));
 event.senderFrame.url=origin+'/auth/';await assert.rejects(()=>capture(event,request));
 assert.equal(captures,1);stop();assert.equal(handlers.size,0);
});

test('실제 창 제어 전환은 같은 앱·로그인·작업 식별자만 받고 추가 조작값과 중복 인자를 거부한다', async () => {
 const {window,event}=fixture(),handlers=new Map();let loggedIn=false,takes=0,returns=0;
 const id='11111111-1111-4111-8111-111111111111',request={jobId:id,controlId:id,revision:0};
 const state={available:true,...request,kind:'generic_input',state:'ai_running'};
 const stop=registerAutomationIpc({ipcMain:{handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)},window,origin,getFailure:()=>null,
  getAgent:()=>({interactionStatus:async()=>state,takeControl:async value=>{assert.deepEqual(value,request);takes++;return{...state,state:'pause_requested'};},returnControl:async value=>{assert.deepEqual(value,request);returns++;return{...state,state:'resuming'};}}),
  requireLogin:async()=>{if(!loggedIn)throw Error('LOGIN_REQUIRED');}});
 const status=handlers.get('jobis:automation:interaction-status'),take=handlers.get('jobis:automation:take-control'),giveBack=handlers.get('jobis:automation:return-control');
 await assert.rejects(()=>take(event,request),/LOGIN_REQUIRED/);loggedIn=true;
 for(const path of ['/auto-apply/','/application-forms/','/jobs/view/','/cover-letters/write/']){event.senderFrame.url=origin+path;assert.equal((await status(event)).state,'ai_running');}
 for(const args of [[],[request,{}],[{...request,url:'https://evil.test'}],[{...request,script:'save()'}],[{...request,revision:-1}],[{...request,jobId:'------------------------------------'}]]){
  await assert.rejects(()=>take(event,...args));await assert.rejects(()=>giveBack(event,...args));
 }
 await assert.rejects(()=>take({...event,senderFrame:{...event.senderFrame}},request));
 assert.equal(takes,0);assert.equal(returns,0);
 assert.equal((await take(event,request)).state,'pause_requested');assert.equal(takes,1);assert.equal(returns,0);
 assert.equal((await giveBack(event,request)).state,'resuming');assert.equal(returns,1);
 event.senderFrame.url=origin+'/auth/';await assert.rejects(()=>giveBack(event,request));assert.equal(returns,1);
 stop();assert.equal(handlers.size,0);
});
