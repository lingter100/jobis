import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(source, additions = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(source, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    process: { env: {} },
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    ...additions,
  });
  return exports;
}

const input = {
  question: "지원 동기를 작성해 주세요.",
  jobContext: "합성기업 백엔드 개발",
  maxLength: 700,
  mode: "draft",
  currentAnswer: "",
  questionConfirmed: true,
};

const suggestion = {
  model: "gpt-5.4-nano",
  answer: "저장 경험을 바탕으로 작성한 합성 답변",
  characterCount: 20,
  maxLength: 700,
  reasons: ["경험 연결"],
  evidence: [],
  missingInformation: [],
  safetyTrimmed: false,
};

test("AI 요청은 CSRF와 세션을 사용하고 확인한 문항만 중앙 API로 보낸다", async () => {
  const calls = [];
  const { requestCoverLetterSuggestion } = load("../../src/features/cover-letter/ai-api.ts", {
    fetch: async (url, options) => {
      calls.push({ url, options });
      return calls.length === 1
        ? {
            ok: true,
            status: 200,
            json: async () => ({ token: "synthetic-csrf", headerName: "X-Test-CSRF" }),
          }
        : { ok: true, status: 200, json: async () => suggestion };
    },
  });
  const result = await requestCoverLetterSuggestion(input, new AbortController().signal);

  assert.equal(result.model, "gpt-5.4-nano");
  assert.ok(calls[0].url.endsWith("/auth/csrf"));
  assert.ok(calls[1].url.endsWith("/cover-letter-ai/suggestions"));
  assert.equal(calls[1].options.credentials, "include");
  assert.equal(calls[1].options.headers["X-Test-CSRF"], "synthetic-csrf");
  assert.deepEqual(JSON.parse(calls[1].options.body), input);
  assert.equal("experiences" in JSON.parse(calls[1].options.body), false);
});

test("AI 오류 코드는 키 미설정과 요청 한도를 구분해 안내한다", async () => {
  let call = 0;
  const { requestCoverLetterSuggestion } = load("../../src/features/cover-letter/ai-api.ts", {
    fetch: async () =>
      ++call === 1
        ? {
            ok: true,
            status: 200,
            json: async () => ({ token: "synthetic", headerName: "X-Test" }),
          }
        : {
            ok: false,
            status: 503,
            json: async () => ({ code: "COVER_LETTER_AI_NOT_CONFIGURED" }),
          },
  });
  await assert.rejects(
    requestCoverLetterSuggestion(input, new AbortController().signal),
    (error) => error.code === "COVER_LETTER_AI_NOT_CONFIGURED" && error.message.includes("서버 키"),
  );
});

test("AI 실패 유형과 오류 ID를 구분해 안내한다", async () => {
  const cases = [
    ["COVER_LETTER_AI_OUTPUT_TRUNCATED", "길이 제한"],
    ["COVER_LETTER_AI_SCHEMA_MISMATCH", "응답 형식"],
    ["COVER_LETTER_AI_CONTENT_FILTERED", "안전 정책"],
    ["COVER_LETTER_AI_PROVIDER_REJECTED", "AI 제공자"],
    ["COVER_LETTER_AI_INVALID_REQUEST", "요청 데이터 검증"],
    ["COVER_LETTER_AI_INTERNAL_ERROR", "내부 오류"],
  ];
  for (const [code, expected] of cases) {
    let call = 0;
    const { requestCoverLetterSuggestion } = load("../../src/features/cover-letter/ai-api.ts", {
      fetch: async () =>
        ++call === 1
          ? {
              ok: true,
              status: 200,
              json: async () => ({ token: "synthetic", headerName: "X-Test" }),
            }
          : {
              ok: false,
              status: 502,
              headers: { get: () => null },
              json: async () => ({
                code,
                details: { requestId: "00000000-0000-4000-8000-000000000001" },
              }),
            },
    });
    await assert.rejects(
      requestCoverLetterSuggestion(input, new AbortController().signal),
      (error) =>
        error.code === code &&
        error.requestId === "00000000-0000-4000-8000-000000000001" &&
        error.message.includes(expected) &&
        error.message.includes("오류 ID"),
    );
  }
});

test("90초 제한을 넘으면 현재 답변을 유지한다는 오류를 반환한다", async () => {
  let expire;
  const { requestCoverLetterSuggestion } = load("../../src/features/cover-letter/ai-api.ts", {
    setTimeout: (callback, duration) => {
      assert.equal(duration, 90_000);
      expire = callback;
      return 1;
    },
    clearTimeout: () => {},
    fetch: (_url, options) =>
      new Promise((_resolve, reject) =>
        options.signal.addEventListener("abort", () => reject(new Error("aborted"))),
      ),
  });
  const pending = requestCoverLetterSuggestion(input, new AbortController().signal);
  expire();
  await assert.rejects(
    pending,
    (error) => error.code === "REQUEST_TIMEOUT" && error.message.includes("변경되지 않았습니다"),
  );
});

test("요청 이후 문항이나 답변이 달라지면 늦은 제안을 적용하지 않는다", () => {
  const { canApplyCoverLetterSuggestion } = load(
    "../../src/features/cover-letter/suggestion-guard.ts",
  );
  const snapshot = { itemId: "q1", question: "문항", answer: "원문", maxLength: 500 };
  assert.equal(canApplyCoverLetterSuggestion(snapshot, { ...snapshot }), true);
  assert.equal(canApplyCoverLetterSuggestion(snapshot, { ...snapshot, answer: "수정" }), false);
  assert.equal(
    canApplyCoverLetterSuggestion(snapshot, { ...snapshot, question: "변경 문항" }),
    false,
  );
});

test("편집기는 문항 선택, 초안, 첨삭, 명시 적용 UI를 모두 제공한다", () => {
  const editor = readFileSync(
    new URL("../../src/features/cover-letter/components/CoverLetterEditor.tsx", import.meta.url),
    "utf8",
  );
  const formCheck = readFileSync(
    new URL("../../src/features/application-form/FormCheckPanel.tsx", import.meta.url),
    "utf8",
  );
  for (const text of ["AI 초안 생성", "AI 첨삭", "현재 답변에 적용", "questionConfirmed: true"]) {
    assert.ok(editor.includes(text));
  }
  assert.ok(formCheck.includes("이 문항을 편집기에 사용"));
});
