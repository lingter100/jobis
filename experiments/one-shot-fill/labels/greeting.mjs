// 그리팅 지원서의 정답 표시.
import { EMPTY, END, START, choice, clean, item, occurrenceCounter } from "./common.mjs";

/** 구역 이름이 없는 맨 위 인적 사항 칸: 칸 이름 → 이력 항목. */
const PERSONAL_ITEMS = {
  이름: "fullName",
  영문이름: "englishName",
  생년월일: "birthDate",
  이메일주소: "email",
  연락처: "phone",
  입사가능일자: "availableDate",
  "추천인 정보": "referrer",
};

/** 인적 사항의 고르는 칸: 칸 이름 → [이력 항목, 글자가 다를 때 같은 뜻으로 볼 조건]. */
const PERSONAL_CHOICES = {
  성별: ["gender", (value, option) => option.startsWith(value)],
  병역사항: ["militaryStatus", (value, option) => value === "해당없음" && option === "비대상"],
  지원경로: ["applicationChannel", (value, option) => option.startsWith(value)],
};

const ADDRESS_ITEMS = { 우편번호: "postalCode", 주소: "address", 상세주소: "addressDetail" };

/** 되풀이되는 구역: 구역 이름 → [이력 종류, 글자 칸, 고르는 칸]. n번째 묶음에 n번째 이력을 넣는다. */
const REPEATED_SECTIONS = {
  직장경력: [
    "EMPLOYMENT",
    {
      회사명: "company",
      부서: "department",
      직급: "jobTitle",
      담당업무: "duties",
      "근무기간 시작일": START,
      "근무기간 종료일": END,
    },
    { 고용형태: "employmentType" },
  ],
  공인외국어시험: [
    "LANGUAGE",
    { 시험명: "testName", 취득일: "testDate", 등록번호: "registrationNumber" },
    { 외국어: "language" },
  ],
  "자격증 / 면허증": [
    "CERTIFICATION",
    { 자격증명: "name", 발급기관: "issuer", 취득일: "acquiredDate", 등급: "grade", 등록번호: "certificateNumber" },
    {},
  ],
  수상경력: ["AWARD", { 상훈명: "name", 수여기관: "issuer", 수상일자: "awardedDate", 수상내역: "description" }, {}],
  학내외활동: [
    "ACTIVITY",
    {
      "기관 및 조직명": "organization",
      "활동기간 시작일": "startMonth",
      "활동기간 종료일": "endMonth",
      활동내역: "description",
      역할: "role",
    },
    { 활동구분: "activityType" },
  ],
  교육이수사항: [
    "TRAINING",
    {
      과정명: "name",
      교육기관: "organization",
      "이수기간 시작일": START,
      "이수기간 종료일": END,
      교육시간: "hours",
      주요내용: "description",
    },
    {},
  ],
};

/** 가짜 지원자 누구에게도 자료가 없는 구역. 비워 두는 것이 정답이다. */
const SECTIONS_WITHOUT_DATA = ["프로젝트", "컴퓨터활용능력", "봉사활동", "추천인 정보"];

function personalTruth(field, label, personal) {
  if (PERSONAL_ITEMS[label]) return item(personal, PERSONAL_ITEMS[label]);
  if (PERSONAL_CHOICES[label]) return choice(personal, PERSONAL_CHOICES[label][0], field.options, PERSONAL_CHOICES[label][1]);
  // 서술형 문항은 이력 항목으로 채우지 않는다.
  if (field.kind === "textarea" && !/희망|연봉|거주지|경력기술서/.test(label)) return EMPTY;
  return null;
}

function highSchoolTruth(field, label, row) {
  if (label === "졸업구분") return choice(row, "graduationStatus", field.options);
  if (label === "학교명") return item(row, "school");
  if (label === "계열") return choice(row, "majorCategory", field.options, (value, option) => value.startsWith(option));
  if (label === "재학기간 시작일") return item(row, START);
  if (label === "재학기간 종료일") return item(row, END);
  return null;
}

/**
 * 대학교·대학원 구역. 한 묶음 안에 전공이 여러 번 나올 수 있어 묶음 번호와 전공 번호를 따로 센다.
 * @param state { block: 지금 몇 번째 묶음, major: 이 묶음에서 몇 번째 전공 }
 */
function universityTruth(field, ctx, label, level, row, state) {
  const o = field.options;
  if (ctx === `${level} 학위구분` || label === "학위구분") return choice(row, "degree", o);
  if (ctx === `${level} 입학구분`) return choice(row, "entranceType", o);
  if (ctx === `${level} 주/야간 구분`) return choice(row, "dayOrNight", o);
  if (ctx === `${level} 평점`) return label === "평점" ? choice(row, "gpaScale", o) : item(row, "gpa");
  if (ctx === `${level} 전공`) {
    const first = state.major === 1;
    if (label === "전공") state.major++;
    if (!first) return label === "전공" ? EMPTY : null; // 가짜 지원자는 전공이 하나뿐이다
    if (label === "전공") return item(row, "major");
    if (label === "전공계열")
      return choice(row, "majorCategory", o, (value, option) => option.startsWith(value.replace(/계열$/, "")));
    if (label === "주전공") return choice(row, "majorType", o);
    return null;
  }
  if (label === "학교명") return item(row, "school");
  if (label === "졸업구분") return choice(row, "graduationStatus", o);
  if (label === "재학기간 시작일") return item(row, START);
  if (label === "재학기간 종료일") return item(row, END);
  return null;
}

/**
 * @param fields 논리 칸 목록
 * @param person readResume()의 결과
 * @returns 칸 번호 → 정답
 */
export function greetingTruth(fields, person) {
  const truth = {};
  const personal = person.of("PERSONAL")[0];
  const nth = occurrenceCounter();
  const university = { 대학교: { block: 0, major: 1 }, 대학원: { block: 0, major: 1 } };

  for (const field of fields) {
    const ctx = clean(field.context);
    const label = clean(field.label);
    const set = (value) => {
      if (value) truth[field.n] = value;
    };
    if (field.kind === "file" || /동의/.test(label)) continue;

    if (!ctx) {
      set(personalTruth(field, label, personal));
    } else if (ctx === "현주소") {
      set(item(personal, ADDRESS_ITEMS[label]));
    } else if (ctx === "장애여부" && field.kind === "radio") {
      set(choice(personal, "disabilityStatus", field.options));
    } else if (ctx === "보훈여부" && field.kind === "radio") {
      set(choice(personal, "veteranStatus", field.options));
    } else if (ctx.startsWith("고등학교")) {
      set(highSchoolTruth(field, label, person.of("EDUCATION", ["high"])[0]));
    } else if (ctx.startsWith("대학교") || ctx.startsWith("대학원")) {
      const level = ctx.startsWith("대학교") ? "대학교" : "대학원";
      const state = university[level];
      // 묶음의 시작: 대학교는 학위구분 라디오, 대학원은 학위구분 고르는 칸.
      const startsBlock =
        (level === "대학교" && ctx === "대학교 학위구분") ||
        (level === "대학원" && ctx === "대학원" && label === "학위구분");
      if (startsBlock) {
        state.block++;
        state.major = 1;
      }
      const row = person.of("EDUCATION", level === "대학교" ? ["college", "univ"] : ["grad"])[state.block - 1];
      set(universityTruth(field, ctx, label, level, row, state));
    } else if (REPEATED_SECTIONS[ctx]) {
      const [kind, items, choices] = REPEATED_SECTIONS[ctx];
      const row = person.of(kind)[nth(`${ctx}|${label}|${field.kind}`)];
      if (items[label]) set(item(row, items[label]));
      else if (choices[label]) set(choice(row, choices[label], field.options));
    } else if (ctx === "근무기간" && label === "재직 중") {
      const row = person.of("EMPLOYMENT")[nth(`${ctx}|${label}|${field.kind}`)];
      set(row ? { type: "option", value: row.values.workingStatus === "재직" ? "체크" : "비움" } : EMPTY);
    } else if (SECTIONS_WITHOUT_DATA.includes(ctx) && field.kind !== "select") {
      set(EMPTY);
    }
  }
  return truth;
}
