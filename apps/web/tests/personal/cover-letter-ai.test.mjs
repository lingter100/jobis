import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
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
  postingId: "posting-1",
  positionId: "posting-1-1",
  maxLength: 700,
  mode: "draft",
  currentAnswer: "",
  questionConfirmed: true,
};

const suggestion = {
  model: "gpt-6.1-sol",
  answer: "저장 경험을 바탕으로 작성한 합성 답변",
  characterCount: 20,
  minimumLength: 630,
  lengthRequirementMet: false,
  targetLength: 665,
  maxLength: 700,
  reasons: ["경험 연결"],
  evidence: [],
  usedExperienceIds: [],
  matchedJobRequirementIds: ["posting-description"],
  missingInformation: [],
  safetyTrimmed: false,
  corrected: false,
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

  assert.equal(result.model, "gpt-6.1-sol");
  assert.equal(result.lengthRequirementMet, false);
  assert.ok(calls[0].url.endsWith("/auth/csrf"));
  assert.ok(calls[1].url.endsWith("/cover-letter-ai/suggestions"));
  assert.equal(calls[1].options.credentials, "include");
  assert.equal(calls[1].options.headers["X-Test-CSRF"], "synthetic-csrf");
  assert.deepEqual(JSON.parse(calls[1].options.body), input);
  assert.equal("experiences" in JSON.parse(calls[1].options.body), false);
  assert.equal("jobContext" in JSON.parse(calls[1].options.body), false);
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
    ["COVER_LETTER_AI_LENGTH_TARGET_NOT_MET", "목표 분량"],
    ["COVER_LETTER_AI_JOB_CONTEXT_NOT_MET", "실제 공고"],
    ["COVER_LETTER_AI_POSTING_NOT_FOUND", "채용 공고"],
    ["COVER_LETTER_AI_POSITION_NOT_FOUND", "해당 직무"],
    ["COVER_LETTER_AI_POSTING_UNAVAILABLE", "공고 내용"],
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
  for (const text of [
    "AI 초안 생성",
    "AI 첨삭",
    "현재 답변에 적용",
    "questionConfirmed: true",
    "분량 미달:",
  ]) {
    assert.ok(editor.includes(text));
  }
  assert.ok(formCheck.includes("이 문항을 편집기에 사용"));
});

test("모델 후보를 가져오면 기존 확인을 해제하고 직접 확인 전 AI 요청을 보내지 않는다", async () => {
  const desktopRequire = createRequire(new URL("../../../desktop/package.json", import.meta.url));
  const { chromium } = desktopRequire("playwright");
  const { build } = desktopRequire("esbuild");
  const web = fileURLToPath(new URL("../..", import.meta.url));
  const bundle = await build({
    stdin: {
      contents:
        "import React from 'react';import{createRoot}from'react-dom/client';import{CoverLetterEditor}from'./src/features/cover-letter/components/CoverLetterEditor';createRoot(document.getElementById('root')).render(<CoverLetterEditor/>);",
      resolveDir: web,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NEXT_PUBLIC_API_BASE_URL": '"https://jobis.example.test"' },
    plugins: [
      {
        name: "synthetic-editor-dependencies",
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /^(next\/(navigation|link)|@\/features\/(auth\/components\/AuthProvider|job-posting\/api|application-form\/FormCheckPanel))$/,
            },
            (args) => ({ path: args.path, namespace: "test" }),
          );
          builder.onLoad({ filter: /.*/, namespace: "test" }, (args) => {
            const source = {
              "next/navigation":
                "export function useSearchParams(){return new URLSearchParams(location.search)}",
              "next/link":
                "import React from 'react';export default function Link(props){return React.createElement('a',props)}",
              "@/features/auth/components/AuthProvider":
                "export function useAuth(){return {status:'authenticated',user:{id:1,nickname:'합성 회원'}}}",
              "@/features/job-posting/api":
                "export function useJobPosting(){return {status:'ready',data:{companyName:'합성 회사',positions:[{id:'j',name:'합성 직무',questions:[],applyUrl:'https://recruit.example.test/apply'}]}}}",
              "@/features/application-form/FormCheckPanel":
                "import React from 'react';export function FormCheckPanel({onUseQuestion}){return <><button onClick={()=>onUseQuestion({question:'합성 문항 후보',maxLength:500,requiresConfirmation:true})}>합성 후보 가져오기</button><button onClick={()=>onUseQuestion({question:'공식 문항 원문',maxLength:700})}>공식 문항 가져오기</button></>}",
            }[args.path];
            return { contents: source, loader: "jsx", resolveDir: web };
          });
        },
      },
    ],
  });
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.JOBIS_TEST_BROWSER ??
      fileURLToPath(
        new URL("../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe", import.meta.url),
      ),
  });
  try {
    const page = await browser.newPage(),
      aiRequests = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: '<div id="root"></div>',
        });
      let value;
      if (path.endsWith("/csrf")) value = { token: "synthetic", headerName: "X-Test-CSRF" };
      // 이 공고로 쓰던 글이 없는 회원. 목록 조회가 실패하면 편집기가 새 글을 열지 않는다.
      else if (request.method() === "GET" && path.endsWith("/cover-letters")) value = [];
      else if (path.endsWith("/cover-letter-ai/suggestions")) {
        aiRequests.push(request.postDataJSON());
        value = suggestion;
      } else {
        value = {
          ...request.postDataJSON(),
          ownerId: "1",
          revision: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      }
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(value) });
    });
    await page.goto("https://jobis.example.test/cover-letters/write/?jobId=p&positionId=j");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const answer = page.getByRole("textbox", { name: "답변", exact: true });
    const confirmed = page.getByRole("checkbox", {
      name: "실제 지원 페이지에서 이 문항과 글자 수를 확인했습니다.",
    });
    await answer.fill("기존 답변 원문을 유지합니다.");
    await confirmed.check();
    await page.getByRole("button", { name: "지원 문항 확인", exact: true }).click();
    await page.getByRole("button", { name: "합성 후보 가져오기", exact: true }).click();
    assert.equal(await confirmed.isChecked(), false);
    assert.equal(
      await page.getByRole("textbox", { name: "질문", exact: true }).inputValue(),
      "합성 문항 후보",
    );
    assert.equal(await answer.inputValue(), "기존 답변 원문을 유지합니다.");
    await page.getByText("AI가 찾은 문항 후보를 가져왔습니다.", { exact: false }).waitFor();
    await page.getByRole("button", { name: "AI 초안 생성", exact: true }).click();
    await page
      .getByText("실제 지원 페이지에서 문항과 글자 수를 확인한 뒤 확인 완료를 선택해 주세요.", {
        exact: true,
      })
      .waitFor();
    assert.equal(aiRequests.length, 0);
    await confirmed.check();
    const sent = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/cover-letter-ai/suggestions"),
    );
    await page.getByRole("button", { name: "AI 초안 생성", exact: true }).click();
    await sent;
    assert.equal(aiRequests.length, 1);
    assert.equal(aiRequests[0].question, "합성 문항 후보");
    assert.equal(aiRequests[0].questionConfirmed, true);
    await page.getByText("권장 630~700자 · 목표 665자", { exact: false }).waitFor();
    assert.equal(await answer.inputValue(), "기존 답변 원문을 유지합니다.");
    await page.getByRole("button", { name: "합성 후보 가져오기", exact: true }).click();
    assert.equal(await confirmed.isChecked(), false);
    await page.getByRole("button", { name: "공식 문항 가져오기", exact: true }).click();
    assert.equal(await confirmed.isChecked(), true);
    assert.equal(await answer.inputValue(), "기존 답변 원문을 유지합니다.");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
