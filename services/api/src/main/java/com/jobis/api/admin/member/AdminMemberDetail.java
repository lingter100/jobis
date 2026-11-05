package com.jobis.api.admin.member;

import java.time.Instant;
import java.util.List;

/**
 * 회원 상세 (WF-ADM-08, ADR-0087). 기본 정보(이메일은 가림)·제재 이력·받은 신고·문의 목록만 담는다. 자소서·이력·첨부·문의 본문·신고된 글
 * 본문은 담지 않는다. 각 목록은 최근 50건이다.
 */
public record AdminMemberDetail(
    AdminMemberView member,
    List<Sanction> sanctions,
    List<ReceivedReport> receivedReports,
    List<InquirySummary> inquiries) {

  /**
   * 제재 한 건.
   *
   * @param createdByNickname 제재한 관리자. 표 도입 전 정지를 옮긴 기록은 null
   * @param releasedByNickname 해제한 관리자. 기간 만료·새 정지로 대체면 null
   */
  public record Sanction(
      Long id,
      MemberSanctionType type,
      String reason,
      Instant startedAt,
      Instant endsAt,
      String createdByNickname,
      Instant releasedAt,
      String releasedByNickname,
      String releaseReason) {}

  /**
   * 이 회원이 받은 신고 한 건. 회원 직접 신고와 이 회원이 쓴 글·댓글 신고를 모두 담는다. 신고한 사람은 담지 않는다.
   *
   * @param targetType MEMBER | POST | COMMENT
   */
  public record ReceivedReport(
      Long id, String targetType, Long targetId, String reason, String status, Instant createdAt) {}

  /** 문의 한 건. 본문·첨부·답변 이메일은 담지 않는다. */
  public record InquirySummary(
      Long id, String inquiryNo, String type, String status, Instant createdAt) {}
}
