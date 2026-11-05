import { adminRequest } from "@/features/admin/api";

/** 회원 목록 | 회원 상세 | 전체 이메일 보기 | 문의 상세 (ADR-0088) */
export type PrivacyAccessAction =
  "MEMBER_LIST" | "MEMBER_DETAIL" | "MEMBER_EMAIL_VIEW" | "INQUIRY_DETAIL";

export const PRIVACY_ACCESS_ACTION_LABEL: Record<PrivacyAccessAction, string> = {
  MEMBER_LIST: "회원 목록 조회",
  MEMBER_DETAIL: "회원 상세 조회",
  MEMBER_EMAIL_VIEW: "전체 이메일 보기",
  INQUIRY_DETAIL: "문의 상세 열람",
};

export type PrivacyAccessLog = {
  id: number;
  createdAt: string;
  adminId: number;
  adminNickname: string | null;
  action: PrivacyAccessAction;
  targetType: "MEMBER" | "INQUIRY" | null;
  targetId: number | null;
  /** 조회 조건·결과 회원 ID 등 JSON 문자열 */
  detail: string | null;
  clientIp: string | null;
};

export type PrivacyAccessLogPage = {
  items: PrivacyAccessLog[];
  page: number;
  size: number;
  hasNext: boolean;
};

export type PrivacyAccessLogFilter = {
  /** YYYY-MM-DD, 한국 날짜 */
  from: string;
  to: string;
  adminId: number | null;
  action: PrivacyAccessAction | null;
};

/** 최고 관리자 전용 점검 API. 기록을 고치거나 지우는 API는 없다. */
export const privacyLogApi = {
  list: (filter: PrivacyAccessLogFilter, page: number) => {
    const params = new URLSearchParams({ page: String(page), size: "50" });
    if (filter.from) params.set("from", filter.from);
    if (filter.to) params.set("to", filter.to);
    if (filter.adminId !== null) params.set("adminId", String(filter.adminId));
    if (filter.action) params.set("action", filter.action);
    return adminRequest<PrivacyAccessLogPage>(`/admin/privacy-access-logs?${params}`);
  },
};
