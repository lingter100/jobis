/**
 * 1:1 현직자 과외 소개 화면 문구.
 * 멘토·후기·가격은 화면 확인용 더미 데이터이며, 상품 연동 시 API 데이터로 바꾼다.
 */

export const TUTOR_STATS = [
  { label: "신청자", value: "1,200명+" },
  { label: "현직자 멘토", value: "99명+" },
  { label: "수강생 만족도", value: "4.9 / 5" },
];

export const TUTOR_HERO_CHECKS = ["수업 시작전 환불", "무이자 할부", "멘토 변경 가능"];

export const TUTOR_HERO_LESSONS = [
  { title: "직무 분석 · 방향 설정", round: "1회차", status: "done" },
  { title: "자소서 초안 피드백", round: "2회차", status: "done" },
  { title: "핵심 스토리 구조화 중", round: "3회차", status: "current" },
  { title: "면접 예상 질문 정리", round: "4회차", status: "todo" },
] as const;

export const TUTOR_FAIL_REASONS = [
  { title: "직무 정보 부족", quote: "4500 이상 초봉 받을 수 있는\n직군이 있는지 몰랐어요" },
  { title: "현직에 대한 이해 부족", quote: "준비 많이 했다 생각했는데,\n왜 떨어지는지 모르겠어요" },
  { title: "실전 경험 부족", quote: "실무 경험이 없어서\n면접에서 막막해요" },
  { title: "취업 정보 부족", quote: "제 수험기간 공백기를 선호하는\n직군이 있었다고요?" },
];

export const TUTOR_VIDEO_CATEGORIES = [
  "전체",
  "사업기획",
  "직무선정",
  "자동차구매",
  "자동차영업",
  "해외영업",
];

export const TUTOR_VIDEO_REVIEWS = [
  { category: "직무선정", title: "비전공자 직무 전환 합격 후기", mentee: "마케팅 · 3개월 수강" },
  { category: "자동차영업", title: "완성차 영업직 최종 합격 후기", mentee: "영업 · 2개월 수강" },
  { category: "사업기획", title: "사업기획 신입 합격 후기", mentee: "기획 · 4개월 수강" },
];

export const TUTOR_PROGRAM_STEPS = [
  {
    title: "Level Test",
    description: "해당 산업과 직무 합격이 가능한지 Level Test를 통해 내 실력을 정밀히 체크합니다.",
  },
  {
    title: "희망 산업/직무 맞춤형 현직자 매칭",
    description:
      "가고자 하는 산업/직무의 현직자가 Level Test 기반 나만의 전략을 짜주고 커리큘럼을 구축해줍니다.",
  },
  {
    title: "서류합격률 Up! 면접 답변 척척!",
    description:
      "내가 해온 경험 재설계부터 내가 부족한 부분에 포커싱하여 이론, 문제풀이, 산업 트렌드, 기업분석까지 취업에 필요한 그 모든 것을 채워줍니다.",
  },
  {
    title: "합격했다고 끝? 정규직 될 때까지!",
    description:
      "인턴 합격? 최종 합격?\n3개월 수습과제를 지나 정규직이 될 수 있게끔 회사에 물어보기 어려운 내용을 업계 사수에게 물어보세요.",
  },
];

export const TUTOR_COMPARISON = {
  columns: ["현직자 1:1 과외", "국비지원", "취업 컨설팅", "독학"],
  rows: [
    { label: "맞춤 커리큘럼", values: ["O", "X", "△", "X"] },
    { label: "현직자 피드백", values: ["O", "△", "△", "X"] },
    { label: "회사별 전략", values: ["O", "X", "O", "△"] },
    { label: "합격 후 관리", values: ["O", "X", "X", "X"] },
  ],
};

export const TUTOR_JOB_FILTERS = [
  "전체",
  "SW/IT 개발/운영",
  "기타",
  "마케팅/영업",
  "사업/서비스 기획",
  "인사/총무/운영/구매",
  "재무/회계/데이터",
  "특수 엔지니어링/연구",
];

export const TUTOR_INDUSTRY_FILTERS = [
  "전체",
  "IT/기술 & AI",
  "금융/컨설팅",
  "미디어/일반사무",
  "유통/커머스",
  "제조/자동차",
];

export const TUTOR_MENTORS = [
  {
    name: "이리듐",
    job: "재무/회계/데이터",
    industry: "금융/컨설팅",
    tags: ["기업보험 언더라이팅", "재무회계", "컴플라이언스"],
    points: ["금융 기업보험 언더라이팅 핵심 실무", "글로벌 자격증을 활용한 서류 전략"],
  },
  {
    name: "엘리노어",
    job: "사업/서비스 기획",
    industry: "미디어/일반사무",
    tags: ["영업", "마케팅"],
    points: ["사업기획 직무 이해부터 포트폴리오까지", "현업 기획서 작성 방식 코칭"],
  },
  {
    name: "코다",
    job: "SW/IT 개발/운영",
    industry: "IT/기술 & AI",
    tags: ["백엔드", "코딩테스트"],
    points: ["IT 대기업 코딩테스트·기술면접 대비", "프로젝트 경험 재설계"],
  },
];

export type TutorCurriculum = {
  tab: string;
  name: string;
  summary: string;
  originalPrice?: string;
  price: string;
  priceNote: string;
  phases: { title: string; items: string[] }[];
};

export const TUTOR_CURRICULUMS: TutorCurriculum[] = [
  {
    tab: "1회 진단컨설팅 / 무료",
    name: "진단컨설팅",
    summary: "현재 취업 준비 상태 점검",
    price: "무료",
    priceNote: "1회 한정",
    phases: [{ title: "1회 : 진단", items: ["취업 현황 진단", "목표 직무 방향 제안"] }],
  },
  {
    tab: "8회 단기 / 회당 11만 1천 원",
    name: "8회 단기",
    summary: "탈락 이유부터 취준 기초까지",
    originalPrice: "150만 원",
    price: "89만원",
    priceNote: "40% 할인 3개월 무이자",
    phases: [
      {
        title: "1~3회 : 기초 설계",
        items: ["취업 현황 진단 + 직무 완전 이해", "자소서 전략 수립 + 핵심 역량 발굴"],
      },
      {
        title: "4~6회 : 자소서 완성",
        items: ["자소서 1차 피드백 + 수정", "자소서 최종 완성 + 검토"],
      },
      {
        title: "7~8회 : 면접 대비",
        items: ["모의 면접 1차 + 실전 피드백", "최종 점검 + 지원 전략 수립"],
      },
    ],
  },
  {
    tab: "16회 속성 / 회당 10만 5천 원",
    name: "16회 속성",
    summary: "희망 회사&직군의 기초와 회사별 전략 지원까지",
    price: "168만원",
    priceNote: "44% 할인 무이자",
    phases: [
      { title: "1~6회 : 기초 설계", items: ["희망 산업 기초", "경험 재설계"] },
      { title: "7~16회 : 회사별 전략", items: ["회사별 자소서", "PT·모의 면접"] },
    ],
  },
  {
    tab: "24회 속성 / 회당 9만 4천 5백 원",
    name: "24회 속성",
    summary: "직군 선택부터 경험 재설계, 자소서와 면접 정복",
    price: "227만원",
    priceNote: "50% 할인 무이자",
    phases: [
      { title: "1~8회 : 직군 선택", items: ["직군 탐색", "경험 재설계"] },
      { title: "9~24회 : 실전", items: ["자소서 항목 마스터", "실무형 과제·모의 면접"] },
    ],
  },
];

export const TUTOR_JOIN_STEPS = [
  { icon: "💬", title: "무료 상담 신청", description: "현재 상황 파악 + 목표 직무 분석" },
  { icon: "🤝", title: "현직자 멘토 매칭", description: "목표 직무 현직자와 1:1 매칭" },
  { icon: "📚", title: "맞춤 수업 진행", description: "자소서·면접 커리큘럼 수업 (24회)" },
  { icon: "🏆", title: "최종 합격", description: "실시간 Q&A, 합격에서 멘탈케어까지" },
];

export const TUTOR_REVIEWS = [
  {
    quote: "스펙이 부족하다고 포기할 뻔했는데, 현직자 멘토님 덕분에 합격했습니다.",
    result: "○○타이어 합격",
    period: "3개월 수강",
  },
  {
    quote: "자소서를 수십 번 썼는데도 탈락했었는데 멘토님과 함께하니 서류가 통과됐어요.",
    result: "○○호텔",
    period: "2개월 수강",
  },
  {
    quote: "직무 이해부터 면접까지 체계적으로 준비했습니다. 강력 추천합니다!",
    result: "○○증권 합격",
    period: "4개월 수강",
  },
];

export const TUTOR_PACKAGES = [
  {
    target: "서류/면접\n직전이라면",
    count: "8회",
    badge: "단기",
    summary: "탈락 이유부터 취준 기초까지",
    pricePerLesson: "11만 1천 원",
    discount: "정가 대비 40% 할인",
    features: [
      "1:1 수업 8회",
      "AI역량분석",
      "0교시 Level Test + JD",
      "1교시 취업 전략 + 커리큘럼 구성",
    ],
    recommended: false,
  },
  {
    target: "속성으로\n붙고 싶다면",
    count: "16회",
    badge: "속성",
    summary: "희망 회사&직군의 기초와 회사별 전략 지원까지",
    pricePerLesson: "10만 5천 원",
    discount: "정가 대비 44% 할인",
    features: [
      "1:1 수업 16회",
      "AI역량분석",
      "0교시 Level Test + JD",
      "1교시 취업 전략 + 커리큘럼 구성",
    ],
    recommended: true,
  },
  {
    target: "어떤 질문이 나와도\n답변하고 싶다면",
    count: "24회",
    badge: "반기 보장",
    summary: "딱 맞는 직군 선택부터 경험 재설계, 자소서와 면접 정복",
    pricePerLesson: "9만 4천 5백 원",
    discount: "정가 대비 50% 할인",
    features: [
      "1:1 수업 24회",
      "AI역량분석",
      "0교시 Level Test + JD",
      "1교시 취업 전략 + 커리큘럼 구성",
    ],
    recommended: false,
  },
];

export const TUTOR_FAQS = [
  {
    question: "수업은 어떤 방식으로 진행되나요?",
    answer: "온라인으로 진행되는 비대면 수업이며, 회당 1시간을 기본으로 진행됩니다.",
  },
  {
    question: "수업 횟수와 주기는 어떻게 되나요?",
    answer: "선택한 패키지 횟수에 맞춰, 수강생이 원하는 시간에 멘토와 일정을 조율해 진행합니다.",
  },
  {
    question: "멘토(현직자 선생님)는 어떤 분들이며 어떻게 매칭되나요?",
    answer: "수강생의 희망 산업과 직무에 맞는 현직자 멘토를 매칭합니다.",
  },
  {
    question: "일반적인 취업 컨설팅이나 학원과 무엇이 다른가요?",
    answer: "단편적인 첨삭이 아니라 직무 선정부터 합격 이후까지 한 명의 멘토가 함께합니다.",
  },
  {
    question: "레벨테스트는 무엇인가요?",
    answer:
      "본격적인 수업 전, 수강생의 취업 준비 현황과 역량을 파악하기 위한 사전 진단 과정입니다.",
  },
];

/** 하단 "합격 기업" 띠. 로고 대신 이름으로 보여준다. */
export const TUTOR_PASSED_COMPANIES = [
  "현대모비스",
  "LG화학",
  "삼성전자",
  "현대홈쇼핑",
  "한국수자원공사",
  "LG전자",
  "삼성SDI",
  "롯데이노베이트",
  "DL이앤씨",
  "네이버클라우드",
  "카카오뱅크",
  "컬리",
];
