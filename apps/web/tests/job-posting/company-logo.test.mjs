import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const logos = JSON.parse(
  readFileSync(
    new URL("../../src/features/company/data/company-logos.json", import.meta.url),
    "utf8",
  ),
);
const sourceLogos = JSON.parse(
  readFileSync(
    new URL("../../src/features/job-posting/data/source-company-logos.json", import.meta.url),
    "utf8",
  ),
);
const displayLogos = JSON.parse(
  readFileSync(
    new URL("../../src/features/job-posting/data/source-company-logo-assets.json", import.meta.url),
    "utf8",
  ),
);
const exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL("../../src/features/job-posting/company-logo.ts", import.meta.url),
      "utf8",
    ),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
  {
    exports,
    require: (name) => {
      if (name === "./data/source-company-logo-assets.json") return { default: displayLogos };
      assert.equal(name, "@/features/company/data/company-logos.json");
      return { default: logos };
    },
  },
);
const { companyLogoSource } = exports;

test("화면용 로고 목록은 출처 주소를 제외하고 같은 기업·이미지 경로를 사용한다", () => {
  assert.deepEqual(displayLogos, sourceLogos.map(({ name, src }) => ({ name, src })));
});

test("법인 표기·공백·대소문자가 달라도 같은 기업의 로고를 사용한다", () => {
  for (const name of ["삼성전자", "(주) 삼성전자", "㈜삼성전자", "삼성전자 주식회사"])
    assert.equal(companyLogoSource(name), "/companies/samsung.svg");
  assert.equal(companyLogoSource("주식회사 lg 전자"), "/companies/lg-electronics.webp");
  assert.equal(companyLogoSource("하나은행"), "/companies/bank-1101110672538.png");
});

test("계열사·지점·부분 이름을 다른 기업 로고로 추측하지 않는다", () => {
  for (const name of [
    "삼성",
    "삼성전자서비스",
    "삼성전자 대리점",
    "LG",
    "하나은행 강남지점",
    "",
    "잡이스",
  ])
    assert.equal(companyLogoSource(name), undefined);
});

test("연결한 로고는 모두 실제 정적 파일이 존재한다", () => {
  for (const logo of [...Object.values(logos), ...sourceLogos]) {
    const src = companyLogoSource(logo.name);
    assert.ok(src?.startsWith("/companies/"), logo.name);
    assert.ok(existsSync(new URL(`../../public${src}`, import.meta.url)), `${logo.name}: ${src}`);
  }
});
