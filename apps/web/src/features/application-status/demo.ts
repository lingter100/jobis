import type { ApplicationRow } from "@/features/application-status/status";

/**
 * 로그인 없이 화면을 시험할 때 쓰는 예시 자료 (디자인 시안의 예시와 같다).
 * 실제 사람·팀원의 이력이나 프로젝트를 닮은 내용을 넣지 않는다. 누가 봐도 지어낸 값만 쓴다.
 * NEXT_PUBLIC_DEMO_DATA=1로 빌드했을 때만, 로그인하지 않은 상태에서 보인다. 실제 회사·공고·지원이 아니다.
 */
// process가 없는 환경(구성요소만 묶어 돌리는 테스트)에서도 불러올 수 있게 먼저 확인한다.
export const DEMO = typeof process !== "undefined" && process.env.NEXT_PUBLIC_DEMO_DATA === "1";

/** 예시 지원이 넘어가는 화면. 실제 자동 입력 대신 시안의 화면을 차례로 보여 준다. */
export const demoHref = (screen: string) => `/demo/?screen=${screen}`;

const row = (
  key: string,
  company: string,
  job: string,
  ring: ApplicationRow["ring"],
  group: ApplicationRow["group"],
  message: string,
  dday: string,
  screen: string,
  detail: string,
): ApplicationRow => ({
  key,
  postingId: key,
  positionId: "",
  company,
  job,
  ring,
  group,
  message,
  detail,
  dday,
  href: demoHref(screen),
});

export const DEMO_ROWS: ApplicationRow[] = [
  row(
    "lg",
    "LG전자",
    "SW개발",
    "warn",
    "내 확인 필요",
    "3번 문항 20자 초과",
    "D-2",
    "apply-check",
    "협업 경험 문항이 1,020자로 제한(1,000자)을 넘었습니다. 20자만 줄이면 임시 저장할 수 있습니다.",
  ),
  row(
    "hanbit",
    "한빛전자",
    "SW개발 경력",
    "warn",
    "내 확인 필요",
    "빈 문항 1개",
    "D-4",
    "apply-check",
    "입사 후 포부 문항에 넣을 글이 없습니다. 내 자료에서 글을 골라 주세요.",
  ),
  row(
    "naver",
    "네이버",
    "백엔드",
    "run",
    "Jobis가 입력 중",
    "3 / 6 문항",
    "D-5",
    "apply-running",
    "이 PC에서 문항을 차례로 입력하고 있습니다. 창을 닫아도 계속됩니다.",
  ),
  row(
    "kakao",
    "카카오",
    "서버 개발 인턴",
    "done",
    "제출만 남음",
    "임시 저장함",
    "D-7",
    "approve",
    "모든 문항을 입력해 임시 저장했습니다. 확인한 뒤 제출해 주세요.",
  ),
  row(
    "hd",
    "현대자동차",
    "IT기획",
    "idle",
    "담아 둠",
    "자동 입력 전",
    "D-9",
    "apply-ready",
    "담아 둔 공고입니다. 자동 입력을 시작하면 지원서의 문항부터 찾습니다.",
  ),
  row(
    "toss",
    "토스",
    "Product Engineer",
    "idle",
    "담아 둠",
    "자동 입력 전",
    "상시",
    "apply-ready",
    "담아 둔 공고입니다. 자동 입력을 시작하면 지원서의 문항부터 찾습니다.",
  ),
];

export type DemoPosting = {
  id: string;
  title: string;
  company: string;
  field: string;
  dday: string;
  due: string;
  career: string;
  place: string;
};
export const DEMO_POSTINGS: DemoPosting[] = [
  {
    id: "lg",
    title: "SW개발 신입 채용",
    company: "LG전자",
    field: "IT 신입",
    dday: "D-2",
    due: "11월 13일",
    career: "신입",
    place: "서울",
  },
  {
    id: "hanbit",
    title: "SW개발 경력 채용",
    company: "한빛전자",
    field: "IT 경력",
    dday: "D-4",
    due: "11월 15일",
    career: "3년 이상",
    place: "서울",
  },
  {
    id: "naver",
    title: "백엔드 개발자 채용",
    company: "네이버",
    field: "IT 경력",
    dday: "D-5",
    due: "11월 16일",
    career: "경력 무관",
    place: "성남",
  },
  {
    id: "kakao",
    title: "서버 개발 인턴",
    company: "카카오",
    field: "IT 인턴",
    dday: "D-7",
    due: "11월 18일",
    career: "인턴",
    place: "성남",
  },
  {
    id: "hd",
    title: "IT기획 신입 채용",
    company: "현대자동차",
    field: "경영 신입",
    dday: "D-9",
    due: "11월 20일",
    career: "신입",
    place: "서울",
  },
  {
    id: "toss",
    title: "Product Engineer",
    company: "토스",
    field: "IT 경력",
    dday: "상시",
    due: "상시",
    career: "경력 무관",
    place: "서울",
  },
  {
    id: "skh",
    title: "설비 SW 엔지니어",
    company: "SK하이닉스",
    field: "연구 신입",
    dday: "D-12",
    due: "11월 23일",
    career: "신입",
    place: "이천",
  },
  {
    id: "coupang",
    title: "데이터 분석가",
    company: "쿠팡",
    field: "IT 경력",
    dday: "D-14",
    due: "11월 25일",
    career: "2년 이상",
    place: "서울",
  },
];
export const DEMO_SAVED = ["lg", "naver", "hd"];
/** 달력에 찍는 마감일 (2026년 11월) */
export const DEMO_DEADLINES: Record<number, { ring: ApplicationRow["ring"]; company: string }> = {
  13: { ring: "warn", company: "LG전자" },
  15: { ring: "warn", company: "한빛전자" },
  16: { ring: "run", company: "네이버" },
  18: { ring: "done", company: "카카오" },
  20: { ring: "idle", company: "현대자동차" },
};

export const DEMO_MATERIALS = {
  letters: [
    ["지원동기_LG_v2", "1개", "오늘", "LG전자"],
    ["동아리 운영 경험", "1개", "어제", "LG전자, 네이버"],
    ["팀 갈등 해결 경험", "1개", "오늘", "LG전자"],
    ["네이버 백엔드 자소서", "6개", "11월 8일", "네이버"],
    ["카카오 인턴 자소서", "4개", "11월 5일", "카카오"],
    ["공통 성장 과정", "1개", "10월 30일", "사용 전"],
  ],
  experiences: [
    ["(예시) 동네 서점 재고 관리 앱", "2024.03 – 2024.06", "Kotlin"],
    ["(예시) 대학 축제 부스 운영", "2023.05", ""],
    ["(예시) 카페 아르바이트", "2022.07 – 2022.12", ""],
  ],
  profile: [
    ["기본 정보", "홍길동(예시) · 연락처 예시"],
    ["학력", "예시대학교 예시학과 졸업"],
    ["자격증", "예시 자격증"],
  ],
  files: [
    ["photo.jpg", "증명사진", "오늘"],
    ["portfolio.pdf", "포트폴리오", "11월 8일"],
    ["자격증_예시.pdf", "자격증", "10월 30일"],
  ],
};
