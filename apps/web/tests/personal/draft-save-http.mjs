import assert from "node:assert/strict";
import { DraftJobClient } from "../../../desktop/src/draft-job-client.mjs";
import { runDraftCycle } from "../../../desktop/src/draft-job-runner.mjs";
import {
  createDraftWriteGate,
  executeDraftWriteRequest,
} from "../../../desktop/src/draft-write-gate.mjs";
import { inputPageRequestAllowed } from "../../../desktop/src/input-page-policy.mjs";

/** 실제 회원/중앙 HTTP/MySQL/UI와 합성 LG 응답을 연결한다. 실제 기업 저장 시험은 아니다. */
export async function verifyDraftHttp({
  browser,
  page,
  device,
  transport,
  api,
  answer,
  materialRef,
  signal,
  checks,
}) {
  const state = { value: "", writes: 0, contexts: 0, closed: 0 },
    records = new Map(),
    origin = "https://careers.lg.com";
  const store = {
    read: async (key) => structuredClone(records.get(key) ?? null),
    write: async (key, value) => records.set(key, structuredClone(value)),
    remove: async (key) => records.delete(key),
  };
  const openSession = async ({ applicationUrl }) => {
    assert.equal(applicationUrl, origin + "/apply/detail?id=123");
    const context = await browser.newContext({ serviceWorkers: "block" }),
      p = await context.newPage();
    state.contexts++;
    let gate;
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "POST, OPTIONS",
    };
    await context.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (!(inputPageRequestAllowed(request, origin) || (await gate?.allows(request)))) {
        await route.abort();
        return;
      }
      if (url.origin === origin) {
        await route.fulfill({
          contentType: "text/html",
          body: "<title>합성 임시저장 시험</title>",
        });
        return;
      }
      assert.equal(url.origin, "https://api.careers.lg.com");
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      let data;
      if (url.pathname === "/loginUserInfo")
        data = { status: "S", msgCd: "SUCCESS", data: { applicantId: 42 } };
      else if (url.pathname === "/rmk/aplc/retrieveApplicantFormBasicInfo")
        data = {
          status: "S",
          data: {
            rmkPersonalInfo: {
              jobNoticeId: 123,
              applicantId: 42,
              resumeStatus: "TEMP_SAVE",
              applyConfirmDate: null,
            },
            rmkDesireJob: [{ recSectorId: 7 }],
          },
        };
      else if (url.pathname === "/rmk/aplc/retrieveApplicantFormIntroduces")
        data = {
          status: "S",
          data: [
            {
              jobNoticeId: 123,
              recSectorId: 7,
              introduceSeq: 1,
              questionType: "합성 질문",
              questionText: "기존 답변 원문을 보존합니까?",
              guideText: "합성 시험",
              minLength: 1,
              maxLength: 1000,
              value: state.value,
            },
          ],
        };
      else if (url.pathname === "/rmk/aplc/saveApplicantFormIntroduces") {
        const body = request.postDataJSON();
        assert.deepEqual(body, {
          introduceList: [{ jobNoticeId: 123, recSectorId: 7, introduceSeq: 1, value: answer }],
        });
        state.value = body.introduceList[0].value;
        state.writes++;
        data = { status: "S" };
      } else throw new Error("UNEXPECTED_SYNTHETIC_REQUEST");
      await route.fulfill({ headers, json: data });
    });
    await p.goto(applicationUrl);
    return {
      page: p,
      close: async () => {
        state.closed++;
        await context.close();
      },
      executeDraftWrite: async (plan, body, check) => {
        assert.equal(gate, undefined);
        gate = createDraftWriteGate(plan, check);
        try {
          return await executeDraftWriteRequest(p, gate, body);
        } finally {
          gate.close();
        }
      },
    };
  };
  const client = new DraftJobClient(transport),
    args = { device, client, store, openSession, assertOwner: async () => {}, signal };
  assert.equal(await runDraftCycle(args), true);
  assert.equal(state.writes, 0);
  const section = page.getByRole("region", { name: "자기소개서 임시저장 승인" });
  await section
    .getByRole("combobox", { name: "임시저장 답변 question-1" })
    .selectOption(materialRef);
  await section.getByText(answer, { exact: true }).waitFor();
  const button = section.getByRole("button", { name: "확인한 답변 임시저장 승인", exact: true });
  assert.equal(await button.isDisabled(), true);
  await section.getByRole("checkbox").check();
  const lostApproval = process.env.JOBIS_TEST_LOST_DRAFT_APPROVAL === "1";
  const delivered = Promise.withResolvers();
  if (lostApproval)
    await page.route(
      api + "/api/v1/automation-drafts/*/approve",
      async (route) => {
        const response = await route.fetch();
        delivered.resolve(response);
        await route.abort();
      },
      { times: 1 },
    );
  const response = lostApproval
    ? delivered.promise
    : page.waitForResponse(
        (r) =>
          r.url().startsWith(api + "/api/v1/automation-drafts/") &&
          r.url().endsWith("/approve") &&
          r.request().method() === "POST",
      );
  await button.click();
  const approved = await response;
  assert.equal(approved.status(), 200, await approved.text());
  if (lostApproval) {
    await section.getByText("PC의 임시저장 실행을 기다립니다.", { exact: true }).waitFor();
    checks.push("web_lost_approval_response_recovers_from_central_poll");
  }
  checks.push("actual_web_separate_draft_approval_original_preview");
  assert.equal(await runDraftCycle(args), true);
  assert.equal(state.writes, 1);
  assert.equal(state.value, answer);
  assert.equal(state.contexts, 4);
  assert.equal(state.closed, 4);
  await section.getByText("원문 대조 완료 1개 문항 · 최종 제출 안 함", { exact: true }).waitFor();
  await runDraftCycle(args);
  assert.equal(state.writes, 1);
  assert.equal(records.has("draft-current-task"), false);
  checks.push("actual_central_pc_draft_consume_single_write_fresh_readback");
  checks.push("actual_web_draft_receipt_scoped_to_self_introduction");
}
