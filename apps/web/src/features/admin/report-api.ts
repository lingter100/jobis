import { adminRequest } from "@/features/admin/api";
import type { SanctionType } from "@/features/admin/member-api";
import type { MemberStatus } from "@/features/admin/member-api";

export type ReportTargetType = "POST" | "COMMENT" | "MEMBER";
export type ReportStatus = "RECEIVED" | "RESOLVED" | "REJECTED";

export const REPORT_TARGET_LABEL: Record<ReportTargetType, string> = {
  POST: "글",
  COMMENT: "댓글",
  MEMBER: "사용자",
};

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  RECEIVED: "접수",
  RESOLVED: "조치 완료",
  REJECTED: "조치 없음",
};

/** 신고 대상 요약. 대상 행이 없으면 exists가 false이고 나머지는 비어 있다. */
export type ReportTarget = {
  exists: boolean;
  /** 글 제목, 댓글 본문 앞부분, 사용자 닉네임 */
  summary: string | null;
  /** 글이면 자신, 댓글이면 달린 글 */
  postId: number | null;
  /** 글·댓글 작성자 또는 신고된 사용자 */
  memberId: number | null;
  memberNickname: string | null;
  /** 가린 이메일. 전체 이메일은 adminMemberApi.email로만 본다 */
  memberEmail: string | null;
  memberStatus: MemberStatus | null;
  hidden: boolean;
  /** 작성자가 글을 삭제(숨김)했는지. 댓글이면 댓글이 달린 글 기준 */
  authorDeleted: boolean;
};

export type ReportBundle = {
  targetType: ReportTargetType;
  targetId: number;
  reportCount: number;
  firstReportedAt: string;
  lastReportedAt: string;
  target: ReportTarget;
};

export type ReportBundlePage = {
  items: ReportBundle[];
  page: number;
  size: number;
  hasNext: boolean;
};

export type ReportItem = {
  id: number;
  reporterId: number;
  reporterNickname: string | null;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  handledBy: number | null;
  handledByNickname: string | null;
  handledAt: string | null;
};

export type ReportDetail = {
  targetType: ReportTargetType;
  targetId: number;
  target: ReportTarget;
  /** 글·댓글 원문. 숨긴 것도 관리자에게는 보인다 */
  body: string | null;
  /** 댓글이면 달린 글 제목 */
  postTitle: string | null;
  pendingCount: number;
  reports: ReportItem[];
};

export type ReportAction = "hide" | "restore" | "suspend-member" | "reject";

/** WF-ADM-13 신고 관리. 같은 대상의 접수 신고를 묶어 한 번에 처리한다. */
export const adminReportApi = {
  list: (page: number, status: ReportStatus, targetType: ReportTargetType | null) => {
    const params = new URLSearchParams({ page: String(page), size: "20", status });
    if (targetType) params.set("targetType", targetType);
    return adminRequest<ReportBundlePage>(`/admin/reports?${params}`);
  },
  get: (targetType: ReportTargetType, targetId: number) =>
    adminRequest<ReportDetail>(`/admin/reports/${targetType}/${targetId}`),
  /** sanctionType은 사용자 제재(suspend-member)에서만 쓴다. 생략하면 영구 정지다 */
  act: (
    targetType: ReportTargetType,
    targetId: number,
    action: ReportAction,
    reason: string,
    sanctionType?: SanctionType,
  ) =>
    adminRequest<ReportDetail>(`/admin/reports/${targetType}/${targetId}/${action}`, {
      method: "POST",
      body: sanctionType ? { reason, type: sanctionType } : { reason },
    }),
};
