// 토스 계열 지원서의 정답 표시.
import { EMPTY, END, START, anyRow, clean, item, occurrenceCounter } from "./common.mjs";

const PERSONAL_ITEMS = { 성: "lastName", 이름: "firstName", 이메일: "email", 전화번호: "phone" };

const JOB_ITEMS = {
  회사명: "company",
  "담당 직무명": "jobTitle",
  "재직 기간 시작일 (입사일)": START,
  "재직 기간 종료일 (퇴사일)": END,
};

/** 신입/경력을 고르는 칸. 인턴만 한 지원자는 어느 쪽인지 정할 수 없어 채점하지 않는다. */
function careerTypeTruth(field, jobs) {
  const hasRealJob = jobs.some((row) => row.values.employmentType !== "인턴");
  if (hasRealJob) return { type: "option", value: field.options.find((option) => option === "경력") };
  if (!jobs.length) return { type: "option", value: field.options.find((option) => option.startsWith("신입")) };
  return null;
}

export function tossTruth(fields, person) {
  const truth = {};
  const personal = person.of("PERSONAL")[0];
  const jobs = person.of("EMPLOYMENT");
  const nth = occurrenceCounter();

  for (const field of fields) {
    const label = clean(field.label);
    const set = (value) => {
      if (value) truth[field.n] = value;
    };
    if (field.kind === "file") continue;

    if (field.kind === "radio" && field.options.some((option) => option.startsWith("신입"))) {
      set(careerTypeTruth(field, jobs));
    } else if (PERSONAL_ITEMS[label]) {
      set(item(personal, PERSONAL_ITEMS[label]));
    } else if (JOB_ITEMS[label]) {
      const index = nth(label);
      // 어느 경력을 먼저 적을지는 지원서가 정하지 않는다. 이력 순서와 그 반대 순서를 모두 정답으로 본다.
      const candidates = [...new Set([jobs[index], jobs[jobs.length - 1 - index]].filter(Boolean))];
      set(index < jobs.length ? anyRow(candidates, JOB_ITEMS[label]) : EMPTY);
    } else if (label === "링크") {
      set(anyRow(person.of("LINK"), "url"));
    } else if (/^\d+\.\s/.test(label)) {
      set(EMPTY); // 번호가 붙은 서술형 문항
    }
  }
  return truth;
}
