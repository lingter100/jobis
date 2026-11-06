import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import {
  createLgDraftAdapter,
  inspectLgDraft,
} from "../src/lg-draft-adapter.mjs";
import { runDraftSave } from "../src/draft-save-runner.mjs";
import {
  createDraftWriteGate,
  executeDraftWriteRequest,
} from "../src/draft-write-gate.mjs";
import { inputPageRequestAllowed } from "../src/input-page-policy.mjs";
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
});
const origin = "https://careers.lg.com",
  applicationUrl = origin + "/apply/detail?id=123";

async function fixture(options = {}) {
  const state = {
    account: 42,
    stage: "TEMP_SAVE",
    writes: 0,
    contexts: 0,
    closed: 0,
    paths: [],
    rows: [1, 2].map((n) => ({
      jobNoticeId: 123,
      recSectorId: 7,
      introduceSeq: n,
      questionType: "합성 문항",
      questionText: "합성 질문 " + n,
      guideText: "합성 시험",
      minLength: 3,
      maxLength: 60,
      value: "",
    })),
  };
  const answers = [
    { sequence: 1, value: "  원문 😀\n첫 답변  " },
    { sequence: 2, value: "둘째 답변 원문" },
  ];
  const openSession = async () => {
    const context = await browser.newContext({ serviceWorkers: "block" }),
      page = await context.newPage();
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
        path = new URL(request.url()).pathname;
      if (
        gate?.blocksRedirect(request) ||
        !(
          inputPageRequestAllowed(request, origin) ||
          (await gate?.allows(request))
        )
      ) {
        await route.abort();
        return;
      }
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      if (new URL(request.url()).origin === origin) {
        await route.fulfill({
          contentType: "text/html",
          body: "<title>LG 합성 지원서</title>",
        });
        return;
      }
      state.paths.push(path);
      if (path === "/loginUserInfo") {
        await route.fulfill({
          headers,
          json: {
            status: "S",
            msgCd: "SUCCESS",
            data: { applicantId: state.account },
          },
        });
        return;
      }
      if (path === "/rmk/aplc/retrieveApplicantFormBasicInfo") {
        await route.fulfill({
          headers,
          json: {
            status: "S",
            data: {
              rmkPersonalInfo: {
                jobNoticeId: 123,
                applicantId: state.account,
                resumeStatus: state.stage,
                applyConfirmDate: null,
              },
              rmkDesireJob: [{ recSectorId: 7 }],
            },
          },
        });
        return;
      }
      if (path === "/rmk/aplc/retrieveApplicantFormIntroduces") {
        await route.fulfill({
          headers,
          json: { status: "S", data: state.rows },
        });
        return;
      }
      if (path === "/rmk/aplc/saveApplicantFormIntroduces") {
        const body = request.postDataJSON();
        assert.deepEqual(Object.keys(body), ["introduceList"]);
        state.writes++;
        for (const item of body.introduceList) {
          assert.deepEqual(Object.keys(item).sort(), [
            "introduceSeq",
            "jobNoticeId",
            "recSectorId",
            "value",
          ]);
          assert.equal(item.jobNoticeId, 123);
          assert.equal(item.recSectorId, 7);
          state.rows.find(
            (row) => row.introduceSeq === item.introduceSeq,
          ).value = item.value;
        }
        if (options.lostResponse) {
          await route.abort();
          return;
        }
        await route.fulfill({ headers, json: { status: "S" } });
        return;
      }
      throw Error("허용하지 않은 시험 경로");
    });
    await page.goto(applicationUrl);
    return {
      page,
      close: async () => {
        state.closed++;
        await context.close();
      },
      executeDraftWrite: async (plan, body, check) => {
        gate = createDraftWriteGate(plan, check);
        try {
          return await executeDraftWriteRequest(page, gate, body);
        } finally {
          gate.close();
        }
      },
    };
  };
  const adapter = createLgDraftAdapter({
    applicationUrl,
    sectorId: "7",
    answers,
    openSession,
    checkApproval: async () => {},
  });
  const records = new Map();
  const store = {
    read: async (k) => records.get(k),
    write: async (k, v) => records.set(k, structuredClone(v)),
  };
  const approval = async () => ({
    id: randomUUID(),
    ownerId: "174",
    adapterId: adapter.id,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    ...(await adapter.prepare()),
  });
  return { state, answers, adapter, approval, store, records, openSession };
}
test("답변 없이 선택한 직무의 문항·저장 해시만 준비하고 쓰지 않는다", async () => {
  const f = await fixture();
  const actual = await inspectLgDraft({
    applicationUrl,
    openSession: f.openSession,
  });
  assert.equal(actual.sectorId, "7");
  assert.equal(actual.questions.length, 2);
  assert.deepEqual(
    actual.questions.map((q) => q.key),
    ["question-1", "question-2"],
  );
  assert.equal(f.state.writes, 0);
  assert.equal(f.state.contexts, f.state.closed);
  assert.equal(JSON.stringify(actual).includes(f.answers[0].value), false);
});

for (const lostResponse of [false, true])
  test(`LG 공통 실행기 연결·원문 저장·새 문맥 재조회 ${lostResponse ? "응답 유실" : "정상"}`, async () => {
    const f = await fixture({ lostResponse });
    const approval = await f.approval();
    const result = await runDraftSave({
      approval,
      adapter: f.adapter,
      store: f.store,
      checkApproval: async () => {},
    });
    assert.equal(result.status, "saved_verified");
    assert.equal(result.fieldsVerified, 2);
    assert.equal(f.state.writes, 1);
    assert.deepEqual(
      f.state.rows.map((r) => r.value),
      f.answers.map((a) => a.value),
    );
    assert.equal(f.state.contexts, 4);
    assert.equal(f.state.closed, 4);
    assert.ok(
      f.state.paths.every((p) =>
        [
          "/loginUserInfo",
          "/rmk/aplc/retrieveApplicantFormBasicInfo",
          "/rmk/aplc/retrieveApplicantFormIntroduces",
          "/rmk/aplc/saveApplicantFormIntroduces",
        ].includes(p),
      ),
    );
    const stored = JSON.stringify([...f.records.values()]);
    assert.ok(!stored.includes(f.answers[0].value));
  });

for (const [name, change] of [
  ["다른 직무", (s) => (s.rows[0].recSectorId = 8)],
  ["다른 공고", (s) => (s.rows[0].jobNoticeId = 456)],
  ["문항 누락", (s) => s.rows.pop()],
  ["중복 문항", (s) => (s.rows[1].introduceSeq = 1)],
  ["분량 축소", (s) => (s.rows[0].maxLength = 3)],
  ["제출 상태", (s) => (s.stage = "COMPLETE")],
])
  test(`LG 저장 전 ${name} 차단`, async () => {
    const f = await fixture();
    change(f.state);
    await assert.rejects(() => f.approval(), /PC_DRAFT_/);
    assert.equal(f.state.writes, 0);
    assert.equal(f.state.closed, f.state.contexts);
  });

test("LG 준비 뒤 기존 값·계정·문항 변경이면 원문 덮어쓰기 차단", async () => {
  for (const change of [
    (s) => (s.rows[0].value = "외부에서 수정한 값"),
    (s) => (s.account = 99),
    (s) => (s.rows[0].questionText = "변경된 문항"),
  ]) {
    const f = await fixture(),
      approval = await f.approval();
    change(f.state);
    await assert.rejects(
      () =>
        runDraftSave({
          approval,
          adapter: f.adapter,
          store: f.store,
          checkApproval: async () => {},
        }),
      /PC_DRAFT_PRECONDITION_CHANGED/,
    );
    assert.equal(f.state.writes, 0);
    assert.equal(f.state.contexts, f.state.closed);
  }
});

test("LG 원문을 줄이거나 다른 공고·파일 자료로 바꾸는 입력은 받지 않음", () => {
  const base = {
    applicationUrl,
    sectorId: "7",
    answers: [{ sequence: 1, value: "원문" }],
    openSession: async () => {},
    checkApproval: async () => {},
  };
  for (const extra of [
    { applicationUrl: origin + "/apply/detail?id=123&other=1" },
    { sectorId: "0" },
    { answers: [{ sequence: 1, value: "줄바꿈\r\n변형 금지" }] },
    { answers: [{ sequence: 1, value: "원문", file: "private.pdf" }] },
  ])
    assert.throws(() => createLgDraftAdapter({ ...base, ...extra }));
});
