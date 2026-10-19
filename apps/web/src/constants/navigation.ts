import {
  Award,
  Building2,
  CalendarCheck,
  FileText,
  GraduationCap,
  Map as MapIcon,
  Monitor,
  Search,
  Send,
  Sprout,
  ThumbsUp,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";

export type NavLink = {
  label: string;
  href: string;
  /** 페이지 이동 대신 실행할 동작 (예: 문의 창 열기). 있으면 href는 쓰지 않는다. */
  action?: "inquiry" | "chat";
};

export type NavSubItem = NavLink & {
  description: string;
  icon: LucideIcon;
  /** 메뉴 옆 강조 표시 (예: "N") */
  badge?: string;
};

export type NavMenu = NavLink & {
  items?: NavSubItem[];
};

/** PC 헤더 메뉴. 하위 항목이 있으면 마우스를 올렸을 때 드롭다운으로 보여준다. */
export const PC_NAV_MENUS: NavMenu[] = [
  {
    label: "채용공고",
    href: ROUTES.jobs,
    items: [
      {
        label: "채용달력",
        description: "대기업·공기업·우수기업 채용공고",
        href: ROUTES.calendar,
        icon: CalendarCheck,
      },
      {
        label: "채용공고 목록",
        description: "조건별 공고 모아보기",
        href: ROUTES.jobs,
        icon: Search,
      },
      {
        label: "인턴 채용공고",
        description: "내게 맞는 맞춤형 인턴십 기회 찾기",
        href: ROUTES.interns,
        icon: Sprout,
      },
      {
        label: "직무 교육공고",
        description: "실무 중심 교육으로 스펙쌓기",
        href: ROUTES.trainings,
        icon: Monitor,
      },
    ],
  },
  {
    label: "자기소개서",
    href: ROUTES.coverLetterNew,
    items: [
      {
        label: "자기소개서",
        description: "자소서 작성·보관·지원 관리",
        href: ROUTES.coverLetterNew,
        icon: FileText,
      },
      {
        label: "지원서 자동 입력",
        description: "작성한 자소서로 지원서 자동 입력",
        href: ROUTES.autoApply,
        icon: Send,
      },
      {
        label: "3분 경력기술서",
        description: "AI가 도와주는 쉬운 이직준비",
        href: ROUTES.careerProfile,
        icon: UserRound,
      },
      {
        label: "취준 성장 로드맵",
        description: "체계적인 단계별 취준 가이드",
        href: ROUTES.roadmap,
        icon: MapIcon,
      },
    ],
  },
  {
    label: "기업정보",
    href: ROUTES.companies,
    items: [
      {
        label: "기업정보",
        description: "기업별 공고·연봉·스펙·합격후기",
        href: ROUTES.companies,
        icon: Building2,
      },
      {
        label: "기업추천",
        description: "학교·전공별 추천 기업",
        href: ROUTES.recommendCompany,
        icon: ThumbsUp,
      },
    ],
  },
  {
    label: "취업교육",
    href: ROUTES.comingSoon,
    items: [
      {
        label: "취업 퍼스트클래스",
        description: "소수 정예 멘티 모집",
        href: ROUTES.comingSoon,
        icon: GraduationCap,
        badge: "N",
      },
      {
        label: "1:1 현직자 과외",
        description: "대기업 취업도 커스터마이징!",
        href: ROUTES.tutor,
        icon: UserRound,
      },
      {
        label: "합격코치",
        description: "합격을 위한 최상위 1% 컨설팅",
        href: ROUTES.passCoaches,
        icon: Award,
      },
    ],
  },
  {
    label: "커뮤니티",
    href: ROUTES.community,
  },
];

/** 모바일 헤더에 바로 보이는 링크 */
export const MOBILE_HEADER_LINKS: NavLink[] = [
  { label: "채용달력", href: ROUTES.calendar },
  { label: "채용공고", href: ROUTES.jobs },
  { label: "커뮤니티", href: ROUTES.community },
];

/** 모바일 전체 메뉴(☰) 목록 */
export const MOBILE_MENU_LINKS: NavLink[] = [
  { label: "홈", href: ROUTES.home },
  { label: "채용달력", href: ROUTES.calendar },
  { label: "채용공고", href: ROUTES.jobs },
  { label: "지원서 자동 입력", href: ROUTES.autoApply },
  { label: "기업정보", href: ROUTES.companies },
  { label: "채팅", href: ROUTES.comingSoon, action: "chat" },
  { label: "잡이스 블로그", href: ROUTES.comingSoon },
  { label: "직무교육관", href: ROUTES.trainings },
  { label: "합격코치", href: ROUTES.passCoaches },
  { label: "커뮤니티", href: ROUTES.community },
];

export type FooterLinkGroup = {
  title: string;
  links: NavLink[];
};

export const FOOTER_LINK_GROUPS: FooterLinkGroup[] = [
  {
    title: "잡이스",
    links: [
      { label: "공지사항", href: ROUTES.comingSoon },
      { label: "잡이스 블로그", href: ROUTES.comingSoon },
      { label: "인스타그램", href: ROUTES.comingSoon },
      { label: "유튜브", href: ROUTES.comingSoon },
    ],
  },
  {
    title: "기업서비스",
    links: [
      { label: "채용공고등록", href: ROUTES.comingSoon },
      { label: "광고예약", href: ROUTES.comingSoon },
      { label: "광고/제휴", href: ROUTES.comingSoon },
    ],
  },
];

export const FOOTER_POLICY_LINKS: NavLink[] = [
  { label: "인재채용", href: ROUTES.comingSoon },
  { label: "이용약관", href: ROUTES.comingSoon },
  { label: "개인정보처리방침", href: ROUTES.comingSoon },
  { label: "커뮤니티운영정책", href: ROUTES.comingSoon },
  { label: "FAQ", href: ROUTES.faq },
  { label: "문의", href: ROUTES.comingSoon, action: "inquiry" },
];

/** 모바일 푸터 링크 (참고 사이트 모바일 구성) */
export const MOBILE_FOOTER_LINKS: NavLink[] = [
  { label: "잡이스 블로그", href: ROUTES.comingSoon },
  { label: "인스타그램", href: ROUTES.comingSoon },
  { label: "링크드인", href: ROUTES.comingSoon },
  { label: "기업고객 뉴스레터", href: ROUTES.comingSoon },
];

export const MOBILE_FOOTER_ACTIONS: NavLink[] = [
  { label: "문의하기", href: ROUTES.comingSoon, action: "inquiry" },
  { label: "제휴·광고", href: ROUTES.comingSoon },
];

/**
 * 로그인 후 프로필(👤) 메뉴. 구분선 단위로 묶는다.
 * 로그인 기능 연동 전까지 모두 준비 중 화면으로 연결한다.
 */
export const PROFILE_MENU_GROUPS: NavLink[][] = [
  [
    { label: "내 계정", href: ROUTES.account },
    { label: "이력 · 관심기업 관리", href: ROUTES.accountCareer },
    // 로그인 기능 연동 전까지는 홈으로 이동만 한다.
    { label: "로그아웃", href: ROUTES.home },
  ],
  [
    { label: "이용약관", href: ROUTES.comingSoon },
    { label: "개인정보처리방침", href: ROUTES.comingSoon },
  ],
  [
    { label: "FAQ", href: ROUTES.faq },
    { label: "문의", href: ROUTES.comingSoon, action: "inquiry" },
    { label: "제휴 제안", href: ROUTES.comingSoon },
  ],
];
