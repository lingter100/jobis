import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { attachQuestionBridge } from "../src/local-question-bridge.ts";
import { LG_DETAIL, LG_PREVIEW } from "../src/lg-questions.ts";
import { LG_AUTH, LG_FORM } from "../src/lg-form-metadata.ts";

test("공개 문항은 로그인 없이 반환하고 상세 요청에서만 로그인 후 분량을 추가", {
  skip: process.env.RUNNER_BROWSER_TEST !== "1", timeout: 25_000,
}, async () => {
  const browser=await chromium.launch();
  try {
    const webContext=await browser.newContext(),siteContext=await browser.newContext();
    const web=await webContext.newPage();let authenticated=false,formCalls=0;
    await webContext.route("https://jobis.example/**",r=>r.request().url().endsWith("/api/v1/auth/me")
      ?r.fulfill({json:{id:1}}):r.fulfill({contentType:"text/html; charset=utf-8",body:"<h1>합성 웹</h1>"}));
    await siteContext.route("https://careers.lg.com/**",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:'<button onclick="fetch(\'/synthetic/login\',{method:\'POST\'})">합성 로그인</button>'}));
    await siteContext.route("https://careers.lg.com/synthetic/login",r=>{authenticated=true;return r.fulfill({json:{}});});
    await siteContext.route("https://api.careers.lg.com/**",r=>{
      const path=new URL(r.request().url()).pathname;
      const headers={"Access-Control-Allow-Origin":"https://careers.lg.com","Access-Control-Allow-Credentials":"true",
        "Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
      if(r.request().method()==="OPTIONS")return r.fulfill({headers,status:204});
      if(path===LG_DETAIL)return r.fulfill({headers,json:{status:"S",data:{jobNoticesDetail:{jobNoticesDetail:{jobNoticeId:123},recList:[{jobNoticeId:123,recSectorId:7}]}}}});
      if(path===LG_PREVIEW)return r.fulfill({headers,json:{status:"S",data:{jobNoticeId:123,recSectorId:7,introducePreviewText:"1. 합성 질문"}}});
      if(path===LG_AUTH)return r.fulfill({headers,json:{status:"S",msgCd:authenticated?"SUCCESS":"FAIL",data:authenticated?{loginId:"PRIVATE_MEMBER"}:null}});
      if(path===LG_FORM){formCalls++;return r.fulfill({headers,json:{status:"S",data:[{jobNoticeId:123,recSectorId:7,introduceSeq:1,questionType:"제목",questionText:"합성 질문",guideText:"안내",minLength:50,maxLength:500,value:"PRIVATE_ANSWER"}]}});}
      return r.abort();
    });
    await attachQuestionBridge(web,siteContext,"https://jobis.example");await web.goto("https://jobis.example/application-forms/");
    const request={requestId:"00000000-0000-4000-8000-000000000001",applicationUrl:"https://careers.lg.com/apply/detail?id=123"};
    const first=await web.evaluate(r=>(window as any).jobisQuestionCollector(r),request);
    assert.equal(first.sectors[0].status,"observed");assert.equal(first.formMetadata.status,"needs_auth");assert.equal(formCalls,0);
    const lg=siteContext.pages()[0];assert.equal(lg.url(),"https://careers.lg.com/");
    const pending=web.evaluate(r=>(window as any).jobisQuestionCollector({...r,includeAuthenticated:true}),request);void pending.catch(()=>{});
    await lg.waitForURL("https://careers.lg.com/login");await lg.getByRole("button",{name:"합성 로그인"}).click();
    const second=await pending;assert.equal(second.formMetadata.questions[0].maxLength,500);assert.equal(formCalls,1);
    assert.ok(!JSON.stringify(second).includes("PRIVATE_"));
  } finally {await browser.close();}
});
