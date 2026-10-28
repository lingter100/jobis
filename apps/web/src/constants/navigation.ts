import {
  BookOpen,
  Building2,
  CalendarCheck,
  FileText,
  Map as MapIcon,
  Search,
  Send,
  Sparkles,
  ThumbsUp,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";

export type NavLink = {
  label: string;
  href: string;
  /** 페이지 이동 대신 실행할 동작 (예: 문의 창 열기). 있으면 href는 쓰지 않는다. */
  action?: "inquiry";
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
        label: "맞춤 공고 추천",
        description: "내 조건·기술·경험에 맞는 진행 중 공고",
        href: ROUTES.recommend,
        icon: Sparkles,
      },
    ],
  },
  {
    label: "자기소개서",
    href: ROUTES.coverLetters,
    items: [
      {
        label: "내 경험",
        description: "프로젝트·활동·업무 경험 등록과 관리",
        href: ROUTES.experiences,
        icon: BookOpen,
      },
      {
        label: "자기소개서",
        description: "자소서 작성·보관·지원 관리",
        href: ROUTES.coverLetters,
        icon: FileText,
      },
      {
        label: "지원서 자동 입력",
        description: "작성한 자소서로 지원서 자동 입력",
        href: ROUTES.autoApply,
        icon: Send,
      },
      {
        label: "내 이력·첨부자료",
        description: "자격증·증명사진·상장·포트폴리오 보관",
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
  { label: "내 경험", href: ROUTES.experiences },
  { label: "지원서 자동 입력", href: ROUTES.autoApply },
  { label: "기업정보", href: ROUTES.companies },
  { label: "잡이스 블로그", href: ROUTES.comingSoon },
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
      { label: "공지사항", href: ROUTES.notices },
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
 */
export const PROFILE_MENU_GROUPS: NavLink[][] = [
  [
    { label: "내 계정", href: ROUTES.account },
    { label: "내 이력·첨부자료", href: ROUTES.careerProfile },
    { label: "이력 · 관심기업 관리", href: ROUTES.accountCareer },
  ],
  [
    { label: "이용약관", href: ROUTES.comingSoon },
    { label: "개인정보처리방침", href: ROUTES.comingSoon },
  ],
  [
    { label: "FAQ", href: ROUTES.faq },
    { label: "문의", href: ROUTES.comingSoon, action: "inquiry" },
    { label: "내 문의 내역", href: ROUTES.myInquiries },
    { label: "제휴 제안", href: ROUTES.comingSoon },
  ],
];
