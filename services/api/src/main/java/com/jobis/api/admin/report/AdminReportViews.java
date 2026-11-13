package com.jobis.api.admin.report;

import com.jobis.api.community.domain.ReportStatus;
import com.jobis.api.community.domain.ReportTargetType;
import java.time.Instant;
import java.util.List;

/** 관리자 신고 관리 응답 형식 (WF-ADM-13). */
public final class AdminReportViews {

  private AdminReportViews() {}

  /**
   * 신고 대상 요약.
   *
   * @param exists 대상 행이 남아 있는지
   * @param summary 글 제목, 댓글 본문 앞부분, 사용자 닉네임
   * @param postId 글이면 자신, 댓글이면 댓글이 달린 글
   * @param memberId 글·댓글 작성자 또는 신고된 사용자
   * @param memberStatus memberId 회원의 상태
   * @param hidden 글·댓글을 숨겼는지. 사용자는 항상 false
   * @param authorDeleted 작성자가 글을 삭제(숨김)했는지. 댓글이면 댓글이 달린 글 기준. 사용자는 항상 false
   */
  public record Target(
      boolean exists,
      String summary,
      Long postId,
      Long memberId,
      String memberNickname,
      String memberEmail,
      String memberStatus,
      boolean hidden,
      boolean authorDeleted) {}

  public record Bundle(
      ReportTargetType targetType,
      Long targetId,
      Long reportCount,
      Instant firstReportedAt,
      Instant lastReportedAt,
      Target target) {}

  public record BundlePage(List<Bundle> items, int page, int size, boolean hasNext) {}

  public record Report(
      Long id,
      Long reporterId,
      String reporterNickname,
      String reason,
      ReportStatus status,
      Instant createdAt,
      Long handledBy,
      String handledByNickname,
      Instant handledAt) {}

  /**
   * @param body 글·댓글 원문. 숨긴 대상도 관리자에게는 보여 준다. 사용자는 null
   * @param postTitle 댓글이면 댓글이 달린 글 제목
   * @param pendingCount 아직 처리하지 않은(RECEIVED) 신고 수
   */
  public record Detail(
      ReportTargetType targetType,
      Long targetId,
      Target target,
      String body,
      String postTitle,
      long pendingCount,
      List<Report> reports) {}
}
