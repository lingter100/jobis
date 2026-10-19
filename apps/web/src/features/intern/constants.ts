/**
 * 인턴 맞춤 필터. 선택한 값이 공고 특징(tags)에 있으면 노출한다.
 * dividerAfter: 참고 사이트처럼 필터 묶음 사이에 구분선을 둔다.
 */
export const INTERN_FILTERS = [
  {
    id: "noSpec",
    label: "⚡무스펙 인턴",
    options: ["무스펙 인턴", "영어성적 필요 없음", "학점 조건 필요 없음", "인적성/필기 시험 없음"],
  },
  {
    id: "target",
    label: "대학생/졸업생 인턴",
    options: ["대학생 인턴", "졸업생 인턴"],
    dividerAfter: true,
  },
  { id: "period", label: "인턴 기간", options: ["3개월 이하", "3~6개월", "6개월 이상"] },
  { id: "conversion", label: "채용 연계형 여부", options: ["채용 연계형", "체험형"] },
  { id: "youth", label: "청년인턴", options: ["청년인턴"] },
  {
    id: "schedule",
    label: "근무 상세 일정",
    options: ["주 5일", "주 3일 이하", "재택 가능"],
    dividerAfter: true,
  },
  { id: "application", label: "지원서 항목", options: ["자소서 있음", "자소서 없음"] },
] as const;

export type InternFilterId = (typeof INTERN_FILTERS)[number]["id"];
