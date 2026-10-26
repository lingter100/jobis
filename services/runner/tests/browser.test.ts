import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { BrowserRunner } from "../src/browser.ts";
import { Vault } from "../src/security.ts";
import { envelope } from "./command-fixture.ts";

test("합성 브라우저의 현재 분기·소유권·비밀 제외·제출 차단", { skip: process.env.RUNNER_BROWSER_TEST !== "1" }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "runner-browser-"));
  const reader = await readFile(new URL("../../ai/app/ai/form_dom_reader.js", import.meta.url), "utf8")
    .catch(() => readFile(new URL("../src/form_dom_reader.js", import.meta.url), "utf8"));
  const browser = await chromium.launch();const context = await browser.newContext({viewport:{width:1120,height:800}});
  const page = await context.newPage();
  await context.route("https://careers.lg.com/**", r => r.fulfill({ contentType:"text/html", body:`<form><label for="job">직무</label><select id="job" onchange="document.getElementById('extra').hidden=false"><option value="dev">개발</option><option value="design">디자인</option></select><label for="essay">지원 동기</label><textarea id="essay">SYNTHETIC_PRIVATE_ANSWER</textarea><div id="extra" hidden><label for="design">디자인 경험</label><textarea id="design"></textarea></div><button type="submit">제출</button></form>` }));
  await page.goto("https://careers.lg.com/apply/new-apply?id=123");
  const runner = new BrowserRunner(new Vault(root,"ab".repeat(32)),reader);
  const id=randomUUID();runner.sessions.set(id,{id,owner:"1",application:randomUUID(),site:"careers.lg.com",context,page,touched:Date.now(),created:Date.now(),seen:new Set(),tail:Promise.resolve(),loginUntil:0});
  try {
    await assert.rejects(runner.capture("2",id), /SITE_SESSION_NOT_FOUND/);
    const first=await runner.capture("1",id);
    assert.equal(first.access,"authenticated");assert.equal(first.stage.fields.some((f:any)=>f.control_ref==="essay"),true);
    assert.equal(JSON.stringify(first).includes("SYNTHETIC_PRIVATE_ANSWER"),false);
    assert.equal(first.stage.fields.some((f:any)=>f.control_ref==="design"),false);
    await page.selectOption("#job","design");const next=await runner.capture("1",id);
    assert.equal(next.stage.fields.some((f:any)=>f.control_ref==="design"),true);
    assert.deepEqual(next.selections,[{key:"job",value:"design"}]);
    const box=await page.locator('button').boundingBox();
    await assert.rejects(runner.command("1",id,envelope(runner.cipher,"1",id,{type:"click",x:Math.floor(box!.x+2),y:Math.floor(box!.y+2),nonce:randomUUID(),at:Date.now()})),/SUBMISSION_OR_UPLOAD_DISABLED/);
    const c=envelope(runner.cipher,"1",id,{type:"scroll",dy:100,nonce:randomUUID(),at:Date.now()});
    await runner.command("1",id,c);await assert.rejects(runner.command("1",id,c),/COMMAND_EXPIRED/);
    await runner.forget("1","https://careers.lg.com/");assert.equal(await runner.vault.load("1","careers.lg.com"),undefined);
    // 브라우저 프로세스가 사라진 뒤에도 다시 삭제할 수 있다.
    await runner.forget("1","https://careers.lg.com/");
  } finally {await browser.close();await rm(root,{recursive:true,force:true});}
});
