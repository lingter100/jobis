import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
const api = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(new URL("../../src/features/job-posting/metadata.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
  { exports: api },
);

test("보완 정보는 같은 공고·직무에만 적용하고 원문과 문항을 보존한다", () => {
  const posting = {
    id: "demoday-1",
    employmentTypes: [],
    applyUrl: "https://example.com/apply",
    positions: [
      {
        id: "p1",
        employmentType: "",
        employmentTypes: [],
        content: "<p>실제 원문</p>",
        questions: [{ question: "지원 동기" }],
      },
    ],
  };
  const [result] = api.applyPostingMetadata(
    [posting],
    [
      {
        id: "demoday-1",
        logoUrl: "/api/v1/company-logos/hash.png",
        employmentTypes: ["정규직"],
        applyUrl: "https://wrong.example.com",
        positions: [
          {
            id: "p1",
            employmentType: "정규직",
            employmentTypes: ["정규직"],
            content: "잘못된 덮어쓰기",
          },
        ],
      },
    ],
  );
  assert.equal(result.logoUrl, "/api/v1/company-logos/hash.png");
  assert.equal(result.positions[0].employmentType, "정규직");
  assert.equal(result.positions[0].content, posting.positions[0].content);
  assert.equal(result.positions[0].questions, posting.positions[0].questions);
  assert.equal(result.applyUrl, posting.applyUrl);
  assert.equal(posting.employmentTypes.length, 0);
  assert.equal(
    api.applyPostingMetadata([posting], [{ id: "other", employmentTypes: ["신입"] }])[0],
    posting,
  );
});


test("중간 수집 주소만 같은 직무의 검증된 실제 지원처로 보완한다", () => {
  const posting = {id:"demoday-1",applyUrl:"https://demoday.co.kr/recruits/1",positions:[{id:"p1",applyUrl:"https://demoday.co.kr/recruits/2"}]};
  const [result] = api.applyPostingMetadata([posting],[{id:"demoday-1",applyUrl:"https://www.wanted.co.kr/wd/10",positions:[{id:"p1",applyUrl:"https://www.wanted.co.kr/wd/20"}]}]);
  assert.equal(result.applyUrl,"https://www.wanted.co.kr/wd/10");
  assert.equal(result.positions[0].applyUrl,"https://www.wanted.co.kr/wd/20");
  const [invalid] = api.applyPostingMetadata([posting],[{id:"demoday-1",applyUrl:"https://www.wanted.co.kr.evil.test/wd/10"}]);
  assert.equal(invalid.applyUrl,posting.applyUrl);
});
