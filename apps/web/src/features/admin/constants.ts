import { ROUTES } from "@/constants/routes";
import type { AdminLevel } from "@/features/auth/api";

export type AdminMenuItem = {
  /** 요구사항 명세서 3.2절 화면 ID */
  screenId: string;
  label: string;
  href: string;
  description: string;
  /** 최고 관리자만 보는 메뉴. 권한 경계는 API가 검사한다 (ADR-0090). */
  superOnly?: boolean;
};

/** 관리자 메뉴. 순서는 운영 업무 빈도 순이다. 대시보드·수집·공고·기업·실행 모니터링은 후속 범위다. */
export const ADMIN_MENU: AdminMenuItem[] = [
  {
    screenId: "SC-31",
    label: "공지사항",
    href: ROUTES.adminNotices,
    description: "공지 작성·게시·내리기",
  },
  {
    screenId: "SC-31",
    label: "FAQ",
    href: ROUTES.adminFaqs,
    description: "FAQ 항목 작성·순서·게시",
  },
  {
    screenId: "SC-30",
    label: "문의",
    href: ROUTES.adminInquiries,
    description: "문의 확인·상태 변경·답변",
  },
  {
    screenId: "SC-29",
    label: "회원",
    href: ROUTES.adminUsers,
    description: "회원 검색·이용 정지·해제",
  },
  {
    screenId: "SC-39",
    label: "관리자 계정",
    href: ROUTES.adminAccounts,
    description: "관리자 계정 발급·권한 변경·이용 중지·해지",
    superOnly: true,
  },
  {
    screenId: "SC-29",
    label: "개인정보 조회 기록",
    href: ROUTES.adminPrivacyLogs,
    description: "회원·문의 개인정보 조회 기록 점검 (월 1회 이상)",
    superOnly: true,
  },
  {
    screenId: "SC-33",
    label: "AI 이용 현황",
    href: ROUTES.adminAiUsage,
    description: "회원·날짜별 AI 초안·첨삭 사용량",
  },
  {
    screenId: "SC-34",
    label: "신고",
    href: ROUTES.adminReports,
    description: "커뮤니티 신고 확인·숨김·복구",
  },
];

/** 권한 단계에 맞는 메뉴. 운영자에게는 최고 관리자 전용 메뉴를 숨긴다. */
export function adminMenuFor(level: AdminLevel | null | undefined): AdminMenuItem[] {
  return ADMIN_MENU.filter((item) => !item.superOnly || level === "SUPER");
}

export const ADMIN_LEVEL_LABEL: Record<AdminLevel, string> = {
  SUPER: "최고 관리자",
  OPERATOR: "운영자",
};
