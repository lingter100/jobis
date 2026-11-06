import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes,createCipheriv,createDecipheriv} from "node:crypto";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve,dirname,basename} from "node:path";
import {recoverLiveDraftReceipts} from "../src/live-draft-recovery.mjs";
import {ProtectedStore} from "../src/protected-store.mjs";

function fixture() {
  let time=Date.now();
  const device={ownerId:"1",deviceId:randomUUID(),expiresAt:new Date(time+86400_000).toISOString()};
  const result={status:"saved_reference_verified",reason:null,writeAttempted:true,fieldsVerified:3,
    approvalSha256:"a".repeat(64),manifestSha256:"b".repeat(64),submissionAuthorized:false};
  const row={schema:"live-draft-job.v1",id:randomUUID(),inputJobId:randomUUID(),...device,
    expiresAt:new Date(time+60000).toISOString(),phase:"receipt_pending",at:time,
    approvalSha256:result.approvalSha256,consumeToken:"c".repeat(64),result};
  const key="live-draft-"+row.inputJobId,memory=new Map([[key,structuredClone(row)]]),calls=[],messages=[];
  const args={device,now:()=>time,assertOwner:async()=>{},notify:(...msg)=>messages.push(msg),
    store:{read:async k=>structuredClone(memory.get(k)),write:async(k,v)=>memory.set(k,structuredClone(v)),
      listKeys:async prefix=>[...memory.keys()].filter(k=>k.startsWith(prefix)).sort()},
    client:{event:async(d,id,action,body)=>{calls.push({id,action,body});
      assert.equal(d,device);assert.equal(id,row.id);assert.equal(action,"result");
      const {consumeToken,...value}=body;assert.equal(consumeToken,row.consumeToken);
      return{id,ownerId:device.ownerId,deviceId:device.deviceId,state:body.status,result:value};}},
  };
  return{args,row,key,memory,calls,messages,advance:ms=>time+=ms};
}

test("결과만 복구하고 확인 응답 뒤 토큰을 제거하며 다음 주기에 재전송하지 않는다",async()=>{
  const f=fixture();assert.equal(await recoverLiveDraftReceipts(f.args),true);
  assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].body,{...f.row.result,consumeToken:f.row.consumeToken});
  assert.equal(f.memory.get(f.key).phase,"finished");assert.equal(f.memory.get(f.key).consumeToken,undefined);
  assert.equal(await recoverLiveDraftReceipts(f.args),false);assert.equal(f.calls.length,1);
});

test("다른 회원·기기와 기기 정보 없는 이전 기록은 전달하지 않는다",async()=>{
  for(const change of [{ownerId:"2"},{deviceId:randomUUID()},{schema:undefined}]) {
    const f=fixture();f.memory.set(f.key,{...f.row,...change});
    assert.equal(await recoverLiveDraftReceipts(f.args),false);assert.equal(f.calls.length,0);
    assert.equal(f.memory.get(f.key).consumeToken,f.row.consumeToken);
  }
});

test("승인 소비 전후 중단은 추가 소비·저장 없이 확인 필요로 끝낸다",async()=>{
  for(const phase of ["preparing","consuming"]) {
    const f=fixture();const {consumeToken,result,...row}=f.row;f.memory.set(f.key,{...row,phase});
    await recoverLiveDraftReceipts(f.args);assert.equal(f.calls.length,0);
    assert.equal(f.memory.get(f.key).phase,"recovery_stopped");
  }
  for(const attempted of [false,true]) {
    const f=fixture();f.memory.set(f.key,{...f.row,phase:"consumed",result:undefined});
    if(attempted)f.memory.set("draft-save-"+f.row.id,{schema:"draft-save-journal.v1",approvalSha256:f.row.approvalSha256,
      phase:"write_attempted",writeAttempted:true});
    await recoverLiveDraftReceipts(f.args);
    assert.equal(f.calls[0].body.status,"needs_review");assert.equal(f.calls[0].body.writeAttempted,attempted);
  }
});

test("재조회가 끝난 실행 기록은 새 관찰 없이 같은 결과로 복구한다",async()=>{
  const f=fixture();f.memory.set(f.key,{...f.row,phase:"consumed",result:undefined});
  f.memory.set("draft-save-"+f.row.id,{schema:"draft-save-journal.v1",approvalSha256:f.row.approvalSha256,
    phase:"finished",writeAttempted:true,result:f.row.result});
  await recoverLiveDraftReceipts(f.args);assert.deepEqual(f.calls[0].body,{...f.row.result,consumeToken:f.row.consumeToken});
});

test("응답 유실 시 같은 결과를 재전송하고 대기 중 새 저장을 만들지 않는다",async()=>{
  const f=fixture(),deliver=f.args.client.event;let first=true;
  f.args.client.event=async(...args)=>{const value=await deliver(...args);if(first){first=false;throw new Error("network");}return value;};
  await recoverLiveDraftReceipts(f.args);assert.equal(f.memory.get(f.key).phase,"receipt_pending");
  assert.equal(await recoverLiveDraftReceipts(f.args),false);assert.equal(f.calls.length,1);
  f.advance(30001);await recoverLiveDraftReceipts(f.args);assert.equal(f.calls.length,2);
  assert.deepEqual(f.calls[0],f.calls[1]);assert.equal(f.memory.get(f.key).phase,"finished");
});

test("중앙 거절·다른 완료 응답을 성공으로 승격하지 않는다",async()=>{
  for(const status of [409,422]) {
    const f=fixture();f.args.client.event=async()=>{throw Object.assign(new Error("rejected"),{status});};
    await recoverLiveDraftReceipts(f.args);assert.equal(f.memory.get(f.key).phase,"recovery_stopped");
    assert.equal(f.memory.get(f.key).consumeToken,undefined);
  }
  const f=fixture();f.args.client.event=async()=>({id:f.row.id,ownerId:"1",deviceId:f.row.deviceId,state:"saved_reference_verified",result:{...f.row.result,fieldsVerified:2}});
  await recoverLiveDraftReceipts(f.args);assert.equal(f.memory.get(f.key).phase,"recovery_stopped");
});

test("완료 영수증의 재전송은 승인 수명 이후에도 가능하나 7일 보관 이후에는 중단한다",async()=>{
  const f=fixture();f.memory.set(f.key,{...f.row,expiresAt:new Date(Date.now()-1000).toISOString()});
  await recoverLiveDraftReceipts(f.args);assert.equal(f.calls.length,1);
  const old=fixture();old.memory.set(old.key,{...old.row,expiresAt:new Date(Date.now()-8*86400_000).toISOString()});
  await recoverLiveDraftReceipts(old.args);assert.equal(old.calls.length,0);assert.equal(old.memory.get(old.key).consumeToken,undefined);
});

test("로그아웃·취소·잘못된 영수증·승인 해시가 다른 기록은 전달하지 않는다",async()=>{
  const logout=fixture();logout.args.assertOwner=async()=>{throw new Error("PC_APP_SIGNIN_REQUIRED");};
  await assert.rejects(recoverLiveDraftReceipts(logout.args));assert.equal(logout.calls.length,0);
  const cancel=fixture(),controller=new AbortController();controller.abort();cancel.args.signal=controller.signal;
  await assert.rejects(recoverLiveDraftReceipts(cancel.args));assert.equal(cancel.calls.length,0);
  const wrong=fixture();wrong.memory.set(wrong.key,{...wrong.row,result:{...wrong.row.result,submissionAuthorized:true}});
  await recoverLiveDraftReceipts(wrong.args);assert.equal(wrong.calls.length,0);assert.equal(wrong.memory.get(wrong.key).phase,"recovery_stopped");
  const mismatch=fixture();mismatch.memory.set(mismatch.key,{...mismatch.row,phase:"consumed"});
  mismatch.memory.set("draft-save-"+mismatch.row.id,{schema:"draft-save-journal.v1",approvalSha256:"d".repeat(64)});
  await assert.rejects(recoverLiveDraftReceipts(mismatch.args));assert.equal(mismatch.calls.length,0);
});

test("같은 저장소의 복구를 병렬 실행하지 않는다",async()=>{
  const f=fixture();let release;const gate=new Promise(resolve=>release=resolve),deliver=f.args.client.event;
  f.args.client.event=async(...args)=>{await gate;return deliver(...args);};
  const pending=recoverLiveDraftReceipts(f.args);
  await assert.rejects(recoverLiveDraftReceipts(f.args),/RECOVERY_RUNNING/);release();await pending;
  assert.equal(f.calls.length,1);
});

test("새 저장소 인스턴스가 암호화된 결과를 읽어 복구한다",async()=>{
  const f=fixture(),dir=await mkdtemp(join(tmpdir(),"jobis-receipt-restart-")),secret=randomBytes(32);
  const crypto={encrypt:async text=>{const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",secret,iv);const data=Buffer.concat([c.update(text),c.final()]);return Buffer.concat([iv,c.getAuthTag(),data]);},
    decrypt:async bytes=>{const c=createDecipheriv("aes-256-gcm",secret,bytes.subarray(0,12));c.setAuthTag(bytes.subarray(12,28));return Buffer.concat([c.update(bytes.subarray(28)),c.final()]).toString();}};
  try {
    const first=new ProtectedStore(dir,crypto);await first.write(f.key,f.row);await first.write("site-private",{sentinel:"NOT_A_RECEIPT"});
    assert.equal((await readFile(join(dir,f.key+".enc"))).includes(Buffer.from(f.row.consumeToken)),false);
    f.args.store=new ProtectedStore(dir,crypto);await recoverLiveDraftReceipts(f.args);
    const result=await new ProtectedStore(dir,crypto).read(f.key);assert.equal(result.phase,"finished");assert.equal(result.consumeToken,undefined);
    assert.deepEqual(await first.listKeys("live-draft-"),[f.key]);await assert.rejects(first.listKeys("../"));
  }finally{
    assert.equal(resolve(dir),dir);assert.equal(dirname(dir),resolve(tmpdir()));
    assert.ok(basename(dir).startsWith("jobis-receipt-restart-"));
    await rm(dir,{recursive:true,force:true});
  }
});
