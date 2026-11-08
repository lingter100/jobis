import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { clearRevokedConnection } from "../src/connection-revocation.mjs";
import { ProtectedStore } from "../src/protected-store.mjs";
// 저장 경계의 합성 회귀. 실제 DPAPI는 Electron 실행 검증에서 별도로 확인한다.
function encryption(key=randomBytes(32)){return {
  encrypt:async text=>{const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",key,iv);const data=Buffer.concat([c.update(text,"utf8"),c.final()]);return Buffer.concat([iv,c.getAuthTag(),data]);},
  decrypt:async b=>{const c=createDecipheriv("aes-256-gcm",key,b.subarray(0,12));c.setAuthTag(b.subarray(12,28));return Buffer.concat([c.update(b.subarray(28)),c.final()]).toString("utf8");}
};}
test("세션은 암호문으로 저장하고 재시작 후 복구하며 다른 키/경로는 거부",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"jobis-pc-store-"));try{
    const crypto=encryption(),store=new ProtectedStore(dir,crypto);const state={ownerId:"1",storageState:{cookies:[{name:"synthetic",value:"PRIVATE_COOKIE_SENTINEL"}]}};
    await store.write("site-example",state);assert.ok(!(await readFile(join(dir,"site-example.enc"))).includes(Buffer.from("PRIVATE_COOKIE")));
    assert.deepEqual(await new ProtectedStore(dir,crypto).read("site-example"),state);
    await assert.rejects(new ProtectedStore(dir,encryption()).read("site-example"));
    await assert.rejects(store.read("../outside"));await store.clear();assert.equal(await store.read("site-example"),null);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test("암호화 실패를 평문 저장으로 대체하지 않고 이전 정상 상태를 유지",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"jobis-pc-store-"));try{
    const store=new ProtectedStore(dir,encryption());await store.write("device",{id:"prior"});const old=await readFile(join(dir,"device.enc"));
    const broken=new ProtectedStore(dir,{encrypt:async()=>{throw new Error("OS_UNAVAILABLE")}});await assert.rejects(broken.write("device",{credential:"PRIVATE_SECRET"}));
    assert.deepEqual(await readFile(join(dir,"device.enc")),old);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test("중앙 기기 자격이 폐기되면 기기 연결과 모든 사이트 로그인 상태를 삭제",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"jobis-pc-store-"));try{
    const store=new ProtectedStore(dir,encryption());
    await store.write("device",{deviceId:"00000000-0000-4000-8000-000000000224",credential:"SYNTHETIC"});
    await store.write("site-lg-careers-v1",{ownerId:"224",storageState:{cookies:[{name:"synthetic",value:"PRIVATE_COOKIE"}]}});
    assert.equal(await clearRevokedConnection({status:503},()=>store.clear()),false);
    assert.notEqual(await store.read("site-lg-careers-v1"),null);
    assert.equal(await clearRevokedConnection({status:401},()=>store.clear()),true);
    assert.equal(await store.read("device"),null);assert.equal(await store.read("site-lg-careers-v1"),null);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test("복호화할 수 없는 기록은 원본 암호문과 중단 기록을 보존하고 새 연결과 분리",async()=>{
  const root=await mkdtemp(join(tmpdir(),"jobis-pc-preserve-"));try{
    const dir=join(root,"protected"),store=new ProtectedStore(dir,encryption());
    await Promise.all([store.write("device",{id:"old"}),store.write("generic-job-test",{phase:"needs_review",receipts:["old-proof"]})]);
    const original=await readFile(join(dir,"device.enc")),journal=await readFile(join(dir,"generic-job-test.enc"));
    const broken=new ProtectedStore(dir,encryption());await assert.rejects(broken.read("device"));
    const preserved=await broken.preserveUnreadable();assert.ok(preserved.startsWith(dir+".unreadable-"));
    assert.deepEqual(await readFile(join(preserved,"device.enc")),original);
    assert.deepEqual(await readFile(join(preserved,"generic-job-test.enc")),journal);
    assert.equal(await broken.read("device"),null);await broken.write("device",{id:"new"});
    assert.deepEqual(await broken.read("device"),{id:"new"});
    assert.deepEqual(await readFile(join(preserved,"device.enc")),original);
  }finally{await rm(root,{recursive:true,force:true});}
});
