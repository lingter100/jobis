import type { ProfileRow } from "@/features/application-profile/api";
import type { FormQuestion } from "@/features/application-form/api";
import type { MaterialCategory } from "@/features/career-profile/types";

/**
 * 지원서가 요구하는 항목 하나와, 그것을 채울 자료가 내 자료에 있는지.
 * 값 자체는 다루지 않는다. 있다/없다만 본다.
 */
export type Need = {
  label: string;
  required: boolean;
  /** true 있음, false 없음, null 이름만으로는 어떤 자료인지 알 수 없어 직접 확인이 필요함 */
  have: boolean | null;
  /** 어디서 채우는지 (예: 이력의 기본정보, 첨부의 이력서) */
  source: string;
};

type Rule = {
  test: RegExp;
  source: string;
  have: (rows: ProfileRow[], files: Set<MaterialCategory>) => boolean;
};

const filled = (rows: ProfileRow[], kind: string, key?: string) =>
  rows.some((row) => row.kind === kind && (key ? row.values[key]?.trim() : true));
const file =
  (...categories: MaterialCategory[]) =>
  (_rows: ProfileRow[], files: Set<MaterialCategory>) =>
    categories.some((category) => files.has(category));

/** 위에서부터 먼저 맞는 규칙을 쓴다. 첨부 항목을 글자 항목보다 먼저 본다(예: "이력서 및 경력기술서"). */
const RULES: Rule[] = [
  {
    test: /이력서|경력\s*기술서|resume|\bcv\b/i,
    source: "첨부의 이력서·경력기술서",
    have: file("RESUME", "CAREER_STATEMENT"),
  },
  { test: /포트폴리오|portfolio/i, source: "첨부의 포트폴리오", have: file("PORTFOLIO") },
  {
    test: /자기\s*소개서|cover\s*letter/i,
    source: "첨부의 자기소개서 파일",
    have: file("COVER_LETTER"),
  },
  { test: /성적/, source: "첨부의 성적증명서", have: file("TRANSCRIPT") },
  { test: /졸업|학위/, source: "첨부의 졸업·학위증명서", have: file("GRADUATION") },
  { test: /증명\s*사진|사진/, source: "첨부의 증명사진", have: file("PHOTO") },
  {
    test: /경력\s*증명|재직\s*증명/,
    source: "첨부의 경력·재직증명서",
    have: file("EMPLOYMENT_PROOF"),
  },
  {
    test: /이메일|e-?mail/i,
    source: "이력의 기본정보 (연락 이메일)",
    have: (rows) => filled(rows, "PERSONAL", "email"),
  },
  {
    test: /전화|휴대|연락처|phone|mobile/i,
    source: "이력의 기본정보 (휴대전화)",
    have: (rows) => filled(rows, "PERSONAL", "phone"),
  },
  {
    // 성과 이름을 따로 받는 칸은 성명 하나로 채우지 않는다.
    test: /^\s*(?:성|last\s*name|family\s*name|surname)\s*\*?\s*$/i,
    source: "이력의 기본정보 (성)",
    have: (rows) => filled(rows, "PERSONAL", "lastName"),
  },
  {
    test: /^\s*(?:first\s*name|given\s*name)\s*\*?\s*$/i,
    source: "이력의 기본정보 (이름 (성 제외))",
    have: (rows) => filled(rows, "PERSONAL", "firstName"),
  },
  {
    test: /성명|이름|\bname\b/i,
    source: "이력의 기본정보 (성명)",
    have: (rows) => filled(rows, "PERSONAL", "fullName"),
  },
  {
    test: /생년월일|birth/i,
    source: "이력의 기본정보 (생년월일)",
    have: (rows) => filled(rows, "PERSONAL", "birthDate"),
  },
  {
    test: /주소|address/i,
    source: "이력의 기본정보 (주소)",
    have: (rows) => filled(rows, "PERSONAL", "address"),
  },
  {
    test: /회사명|직장명|근무처/,
    source: "이력의 경력 (회사명)",
    have: (rows) => filled(rows, "EMPLOYMENT", "company"),
  },
  {
    test: /직무명|담당\s*직무|직위|직책/,
    source: "이력의 경력 (직위·직무)",
    have: (rows) => filled(rows, "EMPLOYMENT", "jobTitle"),
  },
  {
    test: /경력\s*기간|총\s*경력|근무\s*기간/,
    source: "이력의 경력 (입사·퇴사 연월)",
    have: (rows) =>
      filled(rows, "EMPLOYMENT", "startMonth") || filled(rows, "EMPLOYMENT", "startDate"),
  },
  {
    test: /학교|학력|전공/,
    source: "이력의 학력",
    have: (rows) => filled(rows, "EDUCATION", "school"),
  },
  { test: /자격/, source: "이력의 자격", have: (rows) => filled(rows, "CERTIFICATION", "name") },
  {
    test: /어학|토익|toeic|opic/i,
    source: "이력의 어학",
    have: (rows) => filled(rows, "LANGUAGE", "testName"),
  },
  {
    test: /링크|url|github|블로그|홈페이지/i,
    source: "이력의 링크",
    have: (rows) => filled(rows, "LINK"),
  },
];

/** 지원서 항목(서술형 문항 제외)을 내 이력·첨부와 맞춰 본다. */
export function matchNeeds(
  fields: FormQuestion[],
  rows: ProfileRow[],
  categories: MaterialCategory[],
): Need[] {
  const files = new Set(categories);
  return fields.map((field) => {
    const rule = RULES.find((item) => item.test.test(field.label));
    return {
      label: field.label,
      required: field.required,
      have: rule ? rule.have(rows, files) : null,
      source: rule ? rule.source : "어떤 자료인지 이름만으로는 알 수 없어요",
    };
  });
}
