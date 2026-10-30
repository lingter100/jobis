import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
const exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(new URL("../../src/features/job-posting/search.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
  { exports },
);
const {
  searchPostings,
  isPostingClosed,
  INITIAL_POSTING_FILTERS: defaults,
  POSTINGS_PER_PAGE,
} = exports;
const now = Date.parse("2026-10-27T12:00:00+09:00");
const row = (id, extra = {}) => ({
  id,
  companyName: "잡이스",
  title: "Backend 개발자",
  companyType: "중견기업",
  employmentTypes: ["신입", "경력"],
  startAt: "2026-10-01T00:00:00+09:00",
  endAt: "2026-11-01T00:00:00+09:00",
  positions: [
    {
      name: "Backend 개발",
      category: "IT·인터넷",
      employmentType: "경력",
      employmentTypes: ["경력"],
    },
    { name: "영업", category: "영업·고객상담", employmentType: "신입" },
  ],
  ...extra,
});
test("같은 직무의 분야와 채용형태를 함께 검사한다", () => {
  assert.equal(
    searchPostings(
      [row("a")],
      { ...defaults, category: "IT·인터넷", employmentType: "신입" },
      "",
      "latest",
      now,
    ).length,
    0,
  );
  assert.equal(
    searchPostings(
      [row("a")],
      { ...defaults, category: "IT·인터넷", employmentType: "경력" },
      "",
      "latest",
      now,
    ).length,
    1,
  );
});
test("여러 채용형태가 있는 직무와 대소문자·단어 검색을 지원한다", () => {
  const item = row("a", {
    positions: [
      {
        name: "Backend 개발",
        category: "IT·인터넷",
        employmentType: "경력",
        employmentTypes: ["신입", "경력"],
      },
    ],
  });
  assert.equal(
    searchPostings([item], { ...defaults, employmentType: "신입" }, "잡이스 backend", "latest", now)
      .length,
    1,
  );
  assert.equal(searchPostings([item], defaults, "잡이스 design", "latest", now).length, 0);
});
test("수시 공고는 가공 날짜가 지나도 마감으로 처리하지 않는다", () => {
  const rolling = row("r", { isRolling: true, endAt: "2026-01-01T00:00:00+09:00" });
  const expired = row("e", { endAt: "2026-10-26T23:59:59+09:00" });
  assert.equal(isPostingClosed(rolling, now), false);
  assert.equal(searchPostings([rolling, expired], defaults, "", "latest", now).length, 1);
  assert.equal(
    searchPostings([rolling, expired], { ...defaults, excludeClosed: false }, "", "latest", now)
      .length,
    2,
  );
});
test("마감 임박순은 실제 마감 공고를 수시 공고보다 먼저 배치한다", () => {
  const input = [
    row("rolling", { isRolling: true }),
    row("later", { endAt: "2026-11-03T00:00:00+09:00" }),
    row("soon"),
  ];
  assert.deepEqual(
    Array.from(searchPostings(input, defaults, "", "deadline", now), (p) => p.id),
    ["soon", "later", "rolling"],
  );
  assert.equal(input[0].id, "rolling");
});
test("분야별 기업형태와 접수 시작일 정렬 및 24건 표시 기준을 확인한다", () => {
  const input = [
    row("a"),
    row("b", { startAt: "2026-10-26T00:00:00+09:00" }),
    row("c", { companyType: "공기업" }),
  ];
  const result = searchPostings(input, { ...defaults, companyType: "중견기업" }, "", "latest", now);
  assert.deepEqual(
    Array.from(result, (p) => p.id),
    ["b", "a"],
  );
  assert.equal(POSTINGS_PER_PAGE, 24);
});

test("검색어가 다른 직무에만 있으면 선택 조건에 맞는 결과로 섞지 않는다", () => {
  const posting = row("mixed", {
    title: "팀 채용",
    positions: [
      { name: "백엔드 개발자", category: "IT·인터넷", employmentType: "경력" },
      { name: "영업 담당", category: "영업·고객상담", employmentType: "신입" },
    ],
  });
  assert.equal(
    searchPostings(
      [posting],
      { ...defaults, category: "영업·고객상담", employmentType: "신입" },
      "백엔드",
      "latest",
      now,
    ).length,
    0,
  );
});
