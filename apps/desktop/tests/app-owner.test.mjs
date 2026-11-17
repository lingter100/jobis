import assert from "node:assert/strict";
import test from "node:test";
import {build} from "esbuild";
import {createRequire} from "node:module";
import {dirname, resolve, join} from "node:path";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
await build({entryPoints:[join(root,"src/pc-agent.ts")],outfile:join(root,".test-build/owner-agent.cjs"),
  bundle:true,platform:"node",format:"cjs",target:"node24",external:["playwright"]});
const {PcAgent,pcDeviceLabel}=createRequire(import.meta.url)("../.test-build/owner-agent.cjs");
test("연결할 PC 이름은 컴퓨터 이름에서 제어 문자를 빼고 64자로 자르며, 화면에는 기기 번호만 더 알려 준다",async()=>{
  assert.equal(pcDeviceLabel("  DESKTOP-ABC"+String.fromCharCode(10)+" "),"DESKTOP-ABC");
  assert.equal(pcDeviceLabel("가".repeat(80)).length,64);
  assert.equal(pcDeviceLabel(""),"Windows PC");assert.equal(pcDeviceLabel(String.fromCharCode(7)),"Windows PC");
  const {agent}=setup(async()=>"100");await agent.start();
  assert.equal(agent.status().deviceId,"fixture");assert.equal("credential" in agent.status(),false);await agent.stop();
});
function setup(owner){
  let claims=0,inputClaims=0;
  const expiresAt=new Date(Date.now()+60000).toISOString();
  const store={read:async key=>key==='device'?{ownerId:"100",deviceId:"fixture",expiresAt}:null,write:async()=>{},clear:async()=>{}};
  const agent=new PcAgent(store,()=>{},"unused",owner);
  agent.device={ownerId:"100"};
  agent.client={status:async()=>({state:"active",ownerId:"100",expiresAt}),claim:async()=>{claims++;return {job:null};}};
  // 새로 추가된 재조회/저장 큐도 빈 중앙 응답으로 격리한다. 실제 서비스에 접속하지 않는다.
  agent.rechecks={claim:async()=>({recheck:null})};
  agent.genericRechecks={claim:async()=>({recheck:null})};
  agent.drafts={poll:async()=>({drafts:[],candidates:[]})};
  agent.inputJobs={claim:async()=>{inputClaims++;return {job:null};}};
  return {agent,claims:()=>claims,inputClaims:()=>inputClaims};
}
test("앱 로그아웃·다른 회원·인증 통신 실패 시 기기 작업을 받지 않음",async()=>{
  for(const owner of [async()=>null,async()=>"200",async()=>{throw Error("offline");}]){
    const {agent,claims,inputClaims}=setup(owner);try{await agent.cycle();assert.equal(claims(),0);assert.equal(inputClaims(),0);}finally{await agent.stop();}
  }
});
test("같은 회원으로 로그인된 앱만 작업 수신",async()=>{
  const {agent,claims,inputClaims}=setup(async()=>"100");try{await agent.cycle();assert.equal(claims(),1);assert.equal(inputClaims(),1);}finally{await agent.stop();}
});
test("승인 입력 작업은 기존 PC 주기에서 먼저 실행하고 문항 작업과 겹치지 않음",async()=>{
  const {agent,claims}=setup(async()=>"100");let execution=0;
  agent.inputJobs={claim:async()=>({job:{id:"input-fixture"}})};agent.executeInput=async()=>{execution++;};
  try{await agent.cycle();assert.equal(execution,1);assert.equal(claims(),0);}finally{await agent.stop();}
});
test("입력 API 미배포 404만 기존 문항 조회로 진행하고 인증 오류는 무시하지 않음",async()=>{
  for(const status of [404,401]){
    const {agent,claims}=setup(async()=>"100");agent.inputJobs={claim:async()=>{throw Object.assign(new Error("PC_REQUEST_FAILED"),{status});}};
    try{await agent.cycle();assert.equal(claims(),status===404?1:0);}finally{await agent.stop();}
  }
});
test("종료 중 반환된 임대 작업을 실행하지 않음",async()=>{
  const {agent}=setup(async()=>"100");let release, executed=false;
  agent.client.claim=()=>new Promise(r=>{release=r;});agent.execute=async()=>{executed=true;};
  const cycle=agent.cycle();while(!release)await new Promise(r=>setTimeout(r,1));
  const stopped=agent.stop();release({job:{jobId:"fixture"}});await cycle;await stopped;
  assert.equal(executed,false);
});
test("다른 계정으로 재시작해도 이전 연결 해제 경로는 표시",async()=>{
  const {agent}=setup(async()=>"200");await agent.start();assert.equal(agent.status().ownerId,"100");await agent.stop();
});

test("재시작 때 저장 결과만 복구하고 새 입력이나 사이트 저장은 실행하지 않는다",async()=>{
  const {agent,claims,inputClaims}=setup(async()=>"100");
  const deviceId=randomUUID(),id=randomUUID(),jobId=randomUUID();
  const result={status:"saved_reference_verified",reason:null,writeAttempted:true,fieldsVerified:1,
    approvalSha256:"a".repeat(64),manifestSha256:"b".repeat(64),submissionAuthorized:false};
  const key="live-draft-"+jobId;
  const rows=new Map([[key,{schema:"live-draft-job.v1",id,inputJobId:jobId,ownerId:"100",deviceId,
    expiresAt:new Date(Date.now()+60000).toISOString(),phase:"receipt_pending",at:Date.now(),
    approvalSha256:result.approvalSha256,consumeToken:"c".repeat(64),result}]]);
  agent.device={ownerId:"100",deviceId,expiresAt:new Date(Date.now()+60000).toISOString()};
  agent.client.status=async()=>({state:"active",ownerId:"100",expiresAt:agent.device.expiresAt});
  agent.store={read:async key=>rows.get(key),write:async(key,value)=>rows.set(key,structuredClone(value)),
    listKeys:async prefix=>[...rows.keys()].filter(key=>key.startsWith(prefix))};
  let delivered=0;
  agent.drafts={poll:async()=>({drafts:[],candidates:[]}),event:async(_device,received,action,body)=>{
    assert.equal(received,id);assert.equal(action,"result");assert.deepEqual(body,{...result,consumeToken:"c".repeat(64)});
    delivered++;return {id,ownerId:"100",deviceId,state:result.status,result};
  }};
  try {await agent.cycle();assert.equal(delivered,1);assert.equal(claims(),0);assert.equal(inputClaims(),0);
    assert.equal(rows.get(key).phase,"finished");assert.equal(rows.get(key).consumeToken,undefined);
  }finally{await agent.stop();}
});
