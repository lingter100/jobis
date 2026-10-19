/**
 * 합격코치 소개 화면 문구.
 * 코치·후기는 화면 확인용 더미 데이터(가상 인물)이며, 코치 목록 연동 시 API 데이터로 바꾼다.
 */

/** 상단 "합격 사례" 원형 로고 띠 (두 줄) */
export const PASS_CASE_COMPANIES = [
  [
    "이마트",
    "도쿄일렉트론코리아",
    "삼일회계법인",
    "하나증권",
    "제주항공",
    "GS리테일",
    "삼성서울병원",
  ],
  [
    "롯데이노베이트",
    "한화토탈에너지스",
    "LG에너지솔루션",
    "현대엠시트",
    "한화",
    "현대로템",
    "셀트리온",
  ],
];

export const PASS_COACH_SATISFACTIONS = [
  { title: "전략적 준비부터\n실전 도움까지", description: "서류·면접·직무 선택까지 한 번에" },
  { title: "이용 고객 90% 이상\n강력 추천", description: "실제 이용 고객의 추천 비율" },
  { title: "높은 품질과\n긍정적 결과물", description: "검증된 코치만 선별해 소개" },
  { title: "실제 합격으로 이어지는\n경험 증명", description: "코치별 합격 사례 공개" },
];

export const PASS_COACH_REVIEWS = [
  {
    nickname: "***** 남산제비꽃",
    target: "현대차/경영지원",
    content: "구체적인 사례를 기반으로, 되는 것과 안 되는 것 솔직하게 말씀해주셔서 좋았습니다.",
    product: "[합격코치] 1:1 진로직무 및 이직, 커리어 상담",
  },
  {
    nickname: "**** 조약돌빛",
    target: "KT/B2B 세일즈 마케팅",
    content:
      "질문에 친절하게 답변해주셔서 감사했습니다. 다양한 산업군에 대한 이해가 있으신 것 같아 좋았습니다.",
    product: "[합격코치] 자소서 첨삭 + 면접 코칭",
  },
  {
    nickname: "*** 푸른고래",
    target: "공기업/사무",
    content: "제 상황에 맞는 직무 추천해주셔서 많은 도움이 되었습니다.",
    product: "[합격코치] 1:1 진로설계(60분)",
  },
];

export type PassCoach = {
  name: string;
  intro: string;
  badge: string;
  passedCompanies: string[];
  /** 잡이스가 붙이는 코치 소개 코멘트 */
  comment?: string[];
};

export type PassCoachGroup = {
  /** 파란색으로 강조되는 앞부분 */
  highlight?: string;
  title: string;
  coaches: PassCoach[];
};

export const PASS_COACH_GROUPS: PassCoachGroup[] = [
  {
    highlight: "공기업",
    title: "합격 경험 있는 코치",
    coaches: [
      {
        name: "김코치",
        intro: "매년 1천명을 1:1로 코칭하는 9년차 취업 컨설턴트",
        badge: "직무중심첨삭",
        passedCompanies: ["한국농어촌공사", "SL", "CJ제일제당"],
      },
      {
        name: "이컨설턴트",
        intro: "합격 자소서 작성법, 기출문제 중심의 면접지도",
        badge: "공기업면접관",
        passedCompanies: ["한국농어촌공사", "우정청", "경찰청"],
      },
      {
        name: "박쌤",
        intro: "대기업 부장 출신 취업 서포터",
        badge: "리뷰 1천건+",
        passedCompanies: ["경동제약", "근로복지공단"],
      },
    ],
  },
  {
    highlight: "IT 기업",
    title: "합격 경험이 있는 코치",
    coaches: [
      {
        name: "위닝포폴",
        intro: "IT 서비스 기업 PM의 실무 인사이트",
        badge: "포폴 컨설팅",
        passedCompanies: ["네이버", "카카오", "토스"],
      },
    ],
  },
  {
    title: "면접 합격률을 높여주는 코치",
    coaches: [
      {
        name: "최면접",
        intro: "끝까지 함께하는 취업 전문가",
        badge: "사기업",
        passedCompanies: ["국토안전관리원", "농협", "분당서울대병원"],
        comment: [
          "공공기관 재직경험과 대학 취업교육 출강이력이 있어요.",
          "PT, 임원, 롤플레잉 등 어떤 면접이든 꼬리질문까지 준비해 드려요.",
        ],
      },
      {
        name: "굿데이 스피치",
        intro: "사기업, 공기업 합격 사례 반영해 코칭하는 전문가",
        badge: "대기업",
        passedCompanies: ["삼진정공", "해양수산부"],
        comment: [
          "스크립트 첨삭은 물론 비언어적인 부분까지 피드백해요.",
          "돌발 질문과 압박 질문까지 대비해보세요!",
        ],
      },
    ],
  },
];

/** 오른쪽 아래 "맞춤 코치 제안 받기" 입력 항목 (선택 전 안내 문구) */
export const PASS_COACH_SUGGEST_FIELDS = [
  "상품 종류 선택",
  "희망 직무 선택",
  "희망 기업 선택",
  "💬 궁금한 점 입력",
  "🗓️ 희망 상담 시기",
];
