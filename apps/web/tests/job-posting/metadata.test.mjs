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


test("기업 접수 주소와 마감 확인은 해당 직무에만 반영한다", () => {
  const posting={id:"group:kakao-S-4689",applyUrl:"https://www.work24.go.kr/a",positions:[{id:"work24-577977-1",applyUrl:"https://www.work24.go.kr/b"}]};
  const [result]=api.applyPostingMetadata([posting],[{id:posting.id,applyUrl:"https://recruit.kakaohealthcare.com/job_posting/RjZsI1Qo",positions:[{id:"work24-577977-1",applyUrl:"https://recruit.kakaohealthcare.com/job_posting/e9Q82rF9",applicationClosed:true,applicationLinkStatus:"closed"}]}]);
  assert.equal(result.applyUrl,"https://recruit.kakaohealthcare.com/job_posting/RjZsI1Qo");
  assert.equal(result.positions[0].applicationClosed,true);
  const [bad]=api.applyPostingMetadata([posting],[{id:posting.id,applyUrl:"https://recruit.kakaohealthcare.com.evil.test/job_posting/RjZsI1Qo"}]);
  assert.equal(bad.applyUrl,posting.applyUrl);
});


test("등록하지 않은 새 기업도 서버가 확인한 지원처를 반영한다", () => {
  const posting={id:"work24-new",applyUrl:"https://www.work24.go.kr/a",positions:[{id:"p",applyUrl:"https://www.work24.go.kr/a"}]};
  const patch={id:posting.id,applyUrl:"https://brand-new-employer.example.com/jobs/abc",positions:[{id:"p",applyUrl:"https://brand-new-employer.example.com/jobs/abc",applicationLinkStatus:"resolved"}]};
  const [result]=api.applyPostingMetadata([posting],[patch]);
  assert.equal(result.applyUrl,patch.applyUrl);
  assert.equal(result.positions[0].applyUrl,patch.applyUrl);
  patch.positions[0].applicationLinkStatus="blocked";
  assert.equal(api.applyPostingMetadata([posting],[patch])[0].applyUrl,posting.applyUrl);
});


test("원문에서 확보한 접수 주소는 대상 접속 제한과 구분해 반영한다", () => {
  const posting={id:"work24-1",applyUrl:"https://www.work24.go.kr/a",positions:[{id:"p1",applyUrl:"https://www.work24.go.kr/a"}]};
  const [result]=api.applyPostingMetadata([posting],[{id:posting.id,applyUrl:"https://new-employer.example.com/jobs/1",positions:[{id:"p1",applyUrl:"https://new-employer.example.com/jobs/1",applicationLinkStatus:"located"}]}]);
  assert.equal(result.applyUrl,"https://new-employer.example.com/jobs/1");
  assert.equal(result.positions[0].applicationLinkStatus,"located");
});
