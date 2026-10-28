import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { attachQuestionBridge } from "../src/local-question-bridge.ts";
import { LG_DETAIL, LG_PREVIEW } from "../src/lg-questions.ts";
import { LG_AUTH, LG_FORM } from "../src/lg-form-metadata.ts";

test("PC 창: 로그인 재개·저장 직무 변경 재조회·다른 회원 세션 사용 차단", {
  skip: process.env.RUNNER_BROWSER_TEST !== "1", timeout: 40_000,
}, async () => {
  const browser = await chromium.launch();
  try {
    const webContext = await browser.newContext(), siteContext = await browser.newContext();
    const web = await webContext.newPage();let owner = 1, authenticated = false, formSector = 7;
    const calls: string[] = [];
    await webContext.route("https://jobis.example/**", r => r.request().url().endsWith("/api/v1/auth/me")
      ? r.fulfill({ json: { id: owner } }) : r.fulfill({ contentType: "text/html; charset=utf-8", body: "<h1>합성 Jobis</h1>" }));
    await siteContext.route("https://careers.lg.com/**", r => r.fulfill({ contentType: "text/html; charset=utf-8", body:
      '<button onclick="fetch(\'/synthetic/login\',{method:\'POST\'})">합성 로그인</button>' }));
    await siteContext.route("https://careers.lg.com/synthetic/login", r => { authenticated = true; return r.fulfill({ json: {} }); });
    await siteContext.route("https://api.careers.lg.com/**", r => {
      const path = new URL(r.request().url()).pathname;calls.push(path);
      const headers = { "Access-Control-Allow-Origin": "https://careers.lg.com", "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
      if (r.request().method() === "OPTIONS") return r.fulfill({ headers, status: 204 });
      const input = r.request().postDataJSON();
      if(path === LG_AUTH) return r.fulfill({headers,json:{status:"S",msgCd:authenticated?"SUCCESS":"FAIL",data:authenticated?{loginId:"PRIVATE_MEMBER"}:null}});
      if(path === LG_FORM) return r.fulfill({headers,json:{status:"S",data:[{jobNoticeId:123,recSectorId:formSector,introduceSeq:1,
        questionType:"합성 제목",questionText:`직무 ${formSector}의 합성 질문`,guideText:"안내",minLength:100,
        maxLength:formSector===7?700:500,value:"PRIVATE_ANSWER"}]}});
      if (path === LG_DETAIL) return r.fulfill({ headers, json: { status: "S", data: { jobNoticesDetail: {
        jobNoticesDetail: { jobNoticeId: 123 }, recList: [7, 9].map(id => ({ jobNoticeId: 123, recSectorId: id, orgName: "합성 조직", jobGroupName: "직무" + id })) } } } });
      if (path === LG_PREVIEW) return r.fulfill({ headers, json: authenticated || input.recSectorId === "7" ? { status: "S", data: {
        jobNoticeId: 123, recSectorId: input.recSectorId, introducePreviewText: `1. 직무 ${input.recSectorId}의 합성 질문` } }
        : { status: "E", msgCd: "NO_SESSION_DATA" } });
      return r.abort();
    });
    await attachQuestionBridge(web, siteContext, "https://jobis.example");
    await web.goto("https://jobis.example/application-forms/");
    const pending = web.evaluate(() => (window as any).jobisQuestionCollector({ requestId: "00000000-0000-4000-8000-000000000001", applicationUrl: "https://careers.lg.com/apply/detail?id=123" }));
    let completed = false;
    void pending.then(() => { completed = true; }, () => { completed = true; });
    void pending.catch(() => {}); // 앞 단계 실패로 브라우저를 닫아도 미처리 rejection을 만들지 않는다.
    const lg = await siteContext.waitForEvent("page", { timeout: 5000 });
    await lg.waitForURL("https://careers.lg.com/login", { timeout: 5000 });
    await new Promise(resolve => setTimeout(resolve, 11_000));
    assert.equal(completed, false, "첫 공개 분야의 성공으로 인증 분야의 대기를 끝내면 안 된다");
    await lg.getByRole("button", { name: "합성 로그인" }).click({ timeout: 3000 });
    const result = await pending;
    assert.equal(result.sectors.length, 2);
    assert.notEqual(result.sectors[0].questions[0].text, result.sectors[1].questions[0].text);
    assert.equal(result.formMetadata.status,"observed");
    assert.deepEqual(result.formMetadata.questions.map((q:any)=>q.sectorId),["7"]);
    assert.ok(!JSON.stringify(result).includes("PRIVATE_"));
    // 사이트에서 저장한 직무가 바뀌면 같은 공고라도 재조회하고, 이전 직무의 분량을 섞지 않는다.
    formSector = 9;
    const changed = await web.evaluate(() => (window as any).jobisQuestionCollector({ requestId: "00000000-0000-4000-8000-000000000002", applicationUrl: "https://careers.lg.com/apply/detail?id=123" }));
    assert.deepEqual(changed.formMetadata.questions.map((q:any)=>q.sectorId),["9"]);
    assert.equal(changed.formMetadata.questions[0].maxLength,500);
    assert.notEqual(changed.formMetadata.sourceSha256,result.formMetadata.sourceSha256);
    assert.deepEqual(changed.sectors.map((s:any)=>s.id),["7","9"]);
    assert.ok(!JSON.stringify(changed).includes("PRIVATE_"));
    assert.ok(calls.every(path => [LG_DETAIL, LG_PREVIEW, LG_AUTH, LG_FORM].includes(path)));
    owner = 2;
    await assert.rejects(web.evaluate(() => (window as any).jobisQuestionCollector({ requestId: "00000000-0000-4000-8000-000000000003", applicationUrl: "https://careers.lg.com/apply/detail?id=123" })), /LOCAL_ACCOUNT_CHANGED_RESTART/);
  } finally { await browser.close(); }
});
