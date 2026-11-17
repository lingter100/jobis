import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// 순수 함수만 시험한다. 화면용 모듈(React·인증·공고 조회)은 빈 모듈로 대신하고, 계산에 쓰는 모듈만 실제 파일을 읽는다.
const REAL = {
  "@/features/application-status/progress": "application-status/progress.ts",
  "@/lib/date": "../lib/date.ts",
};
function load(file, globals = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(new URL(`../../src/features/${file}`, import.meta.url), "utf8"),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      },
    ).outputText,
    { exports, require: (id) => (REAL[id] ? load(REAL[id]) : {}), Intl, Date, ...globals },
  );
  return exports;
}

const { applicationRows, STATUS_GROUPS } = load("application-status/status.ts");
const { inputInfo } = load("apply-run/input-states.ts");

const NOW = new Date("2026-11-17T03:00:00Z");
const posting = {
  companyName: "회사",
  title: "공고",
  positions: [{ id: "j", name: "직무" }],
  isRolling: false,
  endAt: "2026-11-20T14:59:00Z",
};
const favorite = {
  postingId: "p",
  title: "공고",
  companyName: "회사",
  deadlineAt: null,
  availability: "AVAILABLE",
};
const job = (state, expiresAt, extra = {}) => ({
  id: `${state}-${expiresAt}`,
  postingId: "p",
  positionId: "j",
  state,
  expiresAt,
  ...extra,
});
const rows = (jobs, favorites = [favorite]) =>
  applicationRows(jobs, (id) => (id === "p" ? posting : undefined), favorites, NOW);
const OLD = job("expired", "2026-11-10T00:00:00Z");

test("가장 최근 작업이 실패면 확인 필요 줄로 남고 더 오래된 작업이나 담은 공고 줄로 바뀌지 않는다", () => {
  const result = rows([OLD, job("failed", "2026-11-16T00:00:00Z")]);
  assert.equal(result.length, 1);
  assert.equal(result[0].key, "p:j");
  assert.equal(result[0].group, "내 확인 필요");
  assert.equal(result[0].ring, "warn");
  assert.equal(result[0].message, "작업 중단");
  assert.equal(result[0].company, "회사");
  assert.equal(result[0].job, "직무");
  assert.equal(result[0].dday, "D-3");
});

test("지원 완료로 표시한 지원은 지원 완료 묶음에 남는다", () => {
  const result = rows([OLD, job("submitted", "2026-11-16T00:00:00Z")]);
  assert.equal(result.length, 1);
  assert.equal(result[0].group, "지원 완료");
  assert.equal(result[0].ring, "done");
  assert.equal(result[0].message, "지원 완료 표시");
  assert.ok(STATUS_GROUPS.includes("지원 완료"));
});

test("그만둔 지원은 진행 줄에서 빠지고 담아 둔 공고면 시작 전 줄로 돌아간다", () => {
  const result = rows([OLD, job("cancelled", "2026-11-16T00:00:00Z")]);
  assert.equal(result.length, 1);
  assert.equal(result[0].key, "p:");
  assert.equal(result[0].group, "담아 둠");
  assert.equal(result[0].ring, "idle");
  assert.equal(result[0].message, "그만둠 · 자동 입력 전");
  // 담아 두지 않은 공고는 줄을 만들지 않는다.
  assert.equal(rows([OLD, job("cancelled", "2026-11-16T00:00:00Z")], []).length, 0);
  // 그만둔 뒤 다시 시작했으면 새 작업을 보여 준다.
  const again = rows([
    job("cancelled", "2026-11-16T00:00:00Z"),
    job("applying", "2026-11-17T00:00:00Z"),
  ]);
  assert.equal(again.length, 1);
  assert.equal(again[0].message, "입력 중");
});

test("모르는 상태 값도 줄을 숨기지 않고 상태 확인 필요로 보여 준다", () => {
  const result = rows([OLD, job("brand_new_state", "2026-11-16T00:00:00Z")]);
  assert.equal(result.length, 1);
  assert.equal(result[0].message, "상태 확인 필요");
  assert.equal(result[0].group, "내 확인 필요");
});

test("기존 상태와 담은 공고의 표시는 그대로다", () => {
  assert.equal(rows([job("applying", "2026-11-16T00:00:00Z")])[0].group, "Jobis가 입력 중");
  assert.equal(rows([job("input_verified", "2026-11-16T00:00:00Z")])[0].group, "제출만 남음");
  assert.equal(rows([OLD])[0].message, "기한이 끝남");
  const review = rows([
    job("needs_review", "2026-11-16T00:00:00Z", { errorCode: "PC_INPUT_INTERRUPTED" }),
  ]);
  assert.equal(review[0].message, "작업 중단됨");
  const saved = rows([]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].message, "자동 입력 전");
  assert.equal(saved[0].dday, "상시");
  assert.equal(rows([], [{ ...favorite, availability: "DELETED" }]).length, 0);
});

test("자동 지원 화면은 끝난 상태에서 지켜보기를 끝내고 다음 할 일을 알린다", () => {
  for (const state of ["input_verified", "submitted", "failed", "cancelled"])
    assert.equal(inputInfo(state).end, true, state);
  assert.equal(inputInfo("submitted").state, "done");
  assert.equal(inputInfo("failed").state, "fail");
  assert.match(inputInfo("failed").text, /다시 이어가기/);
  assert.match(inputInfo("cancelled").text, /그만뒀어요.*다시 이어가기/);
  // 끝난 상태는 시작 단추를 막는 "진행 중"이 아니다.
  for (const state of ["submitted", "failed", "cancelled"])
    assert.notEqual(inputInfo(state).state, "run", state);
});

test("진행 중이거나 사람을 기다리는 상태는 끝난 것으로 보지 않는다", () => {
  for (const state of ["queued", "observing", "input_queued", "applying"]) {
    assert.equal(inputInfo(state).state, "run", state);
    assert.equal(inputInfo(state).end, undefined, state);
  }
  for (const state of ["awaiting_approval", "waiting_auth", "needs_review", "expired"]) {
    assert.equal(inputInfo(state).state, "wait", state);
    assert.equal(inputInfo(state).end, undefined, state);
  }
});

test("모르는 상태는 끝내지 않되 진행 중으로 두지도 않는다", () => {
  const unknown = inputInfo("brand_new_state");
  assert.equal(unknown.end, undefined);
  assert.equal(unknown.state, "wait");
});

test("자동 지원 진행 신호는 쓴 계정에게만, 정해진 시간 동안만 보인다", () => {
  const store = new Map();
  const window = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    },
    dispatchEvent: () => true,
  };
  const { writeRun, readRun, RUN_STALE_MS, RUN_KEEP_MS } = load("apply-run/run-store.ts", {
    window,
    JSON,
    Event: class {},
  });
  const signal = { ownerId: "1", postingId: "p", positionId: "j", title: "회사 직무", href: "/" };
  writeRun({ ...signal, text: "확인해 주세요", motion: "check" });
  const at = JSON.parse([...store.values()][0]).at;
  assert.equal(readRun("1", at).title, "회사 직무");
  assert.equal(readRun("2", at), null);
  assert.equal(readRun("", at), null);
  assert.equal(readRun("1", at + RUN_KEEP_MS + 1), null);

  writeRun({ ...signal, text: "입력 중", motion: "filling" });
  const filledAt = JSON.parse([...store.values()][0]).at;
  assert.equal(readRun("1", filledAt + RUN_STALE_MS).motion, "filling");
  assert.equal(readRun("1", filledAt + RUN_STALE_MS + 1), null);

  // 계정 표시가 없던 예전 신호는 누구에게도 보이지 않는다.
  store.set([...store.keys()][0], JSON.stringify({ title: "이전", motion: "check", at: filledAt }));
  assert.equal(readRun("1", filledAt), null);

  writeRun(null);
  assert.equal(store.size, 0);
  assert.equal(readRun("1"), null);
});
