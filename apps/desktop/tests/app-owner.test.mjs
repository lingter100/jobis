import assert from "node:assert/strict";
import test from "node:test";
import {build} from "esbuild";
import {createRequire} from "node:module";
import {dirname, resolve, join} from "node:path";
import {fileURLToPath} from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
await build({entryPoints:[join(root,"src/pc-agent.ts")],outfile:join(root,".test-build/owner-agent.cjs"),
  bundle:true,platform:"node",format:"cjs",target:"node24",external:["playwright"]});
const {PcAgent}=createRequire(import.meta.url)("../.test-build/owner-agent.cjs");
function setup(owner){
  let claims=0;
  const store={read:async()=>({ownerId:"100",deviceId:"fixture"}),write:async()=>{}};
  const agent=new PcAgent(store,()=>{},"unused",owner);
  agent.device={ownerId:"100"};
  agent.client={status:async()=>({state:"active",ownerId:"100"}),claim:async()=>{claims++;return {job:null};}};
  return {agent,claims:()=>claims};
}
test("앱 로그아웃·다른 회원·인증 통신 실패 시 기기 작업을 받지 않음",async()=>{
  for(const owner of [async()=>null,async()=>"200",async()=>{throw Error("offline");}]){
    const {agent,claims}=setup(owner);await agent.cycle();assert.equal(claims(),0);await agent.stop();
  }
});
test("같은 회원으로 로그인된 앱만 작업 수신",async()=>{
  const {agent,claims}=setup(async()=>"100");await agent.cycle();assert.equal(claims(),1);await agent.stop();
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
