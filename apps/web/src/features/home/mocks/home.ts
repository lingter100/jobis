/**
 * 홈 화면 확인용 더미 데이터 (가상 기업·가상 사용자). API 연동 시 제거한다.
 * 섹션마다 2~3개만 둔다.
 */

export type HomeBanner = {
  id: string;
  eyebrow: string;
  title: string;
  schedule: string;
  fields: string;
};

export const MOCK_HOME_BANNERS: HomeBanner[] = [
  {
    id: "b1",
    eyebrow: "2026",
    title: "한빛전자\n대졸 신입사원 공채",
    schedule: "10/12 9시 ~ 10/26 23시",
    fields: "SW개발, 회로설계, 경영지원",
  },
  {
    id: "b2",
    eyebrow: "2026년도 제2차",
    title: "누리금융\n신입직원 채용",
    schedule: "10/15 9시 ~ 10/21 17시",
    fields: "일반행정, 전산",
  },
  {
    id: "b3",
    eyebrow: "경력 수시채용",
    title: "잡이스테크\n개발자 채용",
    schedule: "10/1 ~ 11/2 23시",
    fields: "백엔드, 프론트엔드",
  },
];

export const MOCK_SEARCH_KEYWORDS = [
  "한빛전자 신입 채용",
  "누리금융 체험형 인턴",
  "잡이스테크 개발자",
];

export const MOCK_RECOMMEND_TOPICS = [
  "실시간 인기 급상승 🏆",
  "IT·인터넷 전공자가 많이 쓴",
  "한빛전자 공고에 지원했다면",
];

export type ThemeCuration = {
  id: string;
  heading: string;
  title: string;
  description: string;
};

export const MOCK_THEME_CURATIONS: ThemeCuration[] = [
  {
    id: "t1",
    heading: "여기 신입 뽑고 있어요! 기회를 놓치지 마세요",
    title: "신입 공채 모음",
    description: "커리어의 시작을 함께할 주요 기업 모음",
  },
  {
    id: "t2",
    heading: "개발 커리어에 관심있다면",
    title: "IT 기업 개발 직군 추천",
    description: "성장하는 IT 기업에서 개발 역량을 높여보세요",
  },
];

export type PickCompany = {
  id: string;
  companyName: string;
  companyType: string;
  industry: string;
  message: string;
};

export const MOCK_PICK_COMPANIES: PickCompany[] = [
  {
    id: "p1",
    companyName: "한빛전자",
    companyType: "대기업",
    industry: "전자부품 제조업",
    message: "기술로 일상을 바꾸는 한빛전자에서 함께 미래를 그려나갈 인재를 모십니다.",
  },
  {
    id: "p2",
    companyName: "누리금융",
    companyType: "공기업",
    industry: "금융 및 보험업",
    message: "모두를 위한 금융, 누리금융과 함께 성장할 신입직원을 기다립니다.",
  },
  {
    id: "p3",
    companyName: "잡이스테크",
    companyType: "중견기업",
    industry: "소프트웨어 개발 및 공급업",
    message: "취업의 모든 순간을 돕는 서비스를 함께 만들어 갈 동료를 찾습니다.",
  },
];

export type Mission = {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  primary?: boolean;
};

export const MOCK_MISSIONS: Mission[] = [
  {
    id: "m1",
    title: "취업 비법서가 도착했어요",
    description: "1분 설문으로 나만의 합격 비법서를 받아보세요!",
    actionLabel: "리포트 다운로드",
    primary: true,
  },
  {
    id: "m2",
    title: "취업 어려운 사람 손?!",
    description: "대기업 현직자가 내 사수라니",
    actionLabel: "합격하러 가기",
  },
  {
    id: "m3",
    title: "글로벌 커리어를 쌓고 싶다면?",
    description: "외국계 기업 채용공고 모아보기",
    actionLabel: "공고 확인",
  },
];

export type ChatRoom = {
  id: string;
  name: string;
  memberCount: number;
  messages: { id: string; nickname: string; text: string; time: string }[];
};

export const MOCK_CHAT_ROOMS: ChatRoom[] = [
  {
    id: "c1",
    name: "전체",
    memberCount: 3581,
    messages: [
      { id: "1", nickname: "푸른 다람쥐", text: "서류 결과 나온 분 계신가요?", time: "11:10" },
      { id: "2", nickname: "성실한 고슴도치", text: "저는 아직이요 ㅠㅠ", time: "11:12" },
    ],
  },
  {
    id: "c2",
    name: "한빛전자",
    memberCount: 239,
    messages: [
      { id: "1", nickname: "노란 홍여새", text: "코딩테스트 몇 문제 나오나요?", time: "21:10" },
      { id: "2", nickname: "함께하는 도롱뇽", text: "작년엔 2시간에 4문제였어요", time: "21:12" },
    ],
  },
  {
    id: "c3",
    name: "누리금융",
    memberCount: 206,
    messages: [
      { id: "1", nickname: "청량한 히어리", text: "필기 전공 범위 공유해요", time: "10:10" },
      { id: "2", nickname: "공정한 향유고래", text: "감사합니다!", time: "10:11" },
    ],
  },
];

export const MOCK_SUGGESTED_CHAT_ROOMS = ["한빛전자", "30이상 신입지원자", "잡이스테크"];

export type PopularApply = {
  id: string;
  companyName: string;
  positionName: string;
  applicantCount: number;
  gpaAverage: number;
  toeicAverage: number;
};

export const MOCK_POPULAR_APPLIES: PopularApply[] = [
  {
    id: "a1",
    companyName: "한빛전자",
    positionName: "SW개발",
    applicantCount: 366,
    gpaAverage: 3.9,
    toeicAverage: 904.8,
  },
  {
    id: "a2",
    companyName: "누리금융",
    positionName: "일반행정",
    applicantCount: 440,
    gpaAverage: 3.8,
    toeicAverage: 834.4,
  },
];

export const MOCK_SUGGESTED_COMPANIES = ["한빛전자", "누리금융", "잡이스테크"];
