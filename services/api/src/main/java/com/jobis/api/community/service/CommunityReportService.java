package com.jobis.api.community.service;

import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.community.domain.ContentReport;
import com.jobis.api.community.domain.ReportTargetType;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityCommentRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.repository.ContentReportRepository;
import java.time.Clock;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 글·댓글·사용자 신고. 접수(RECEIVED) 상태로 저장하고 처리는 관리자 신고 관리(WF-ADM-13)에서 한다. */
@Service
public class CommunityReportService {

  static final int MAX_REASON_LENGTH = 500;

  private final ContentReportRepository reportRepository;
  private final CommunityPostRepository postRepository;
  private final CommunityCommentRepository commentRepository;
  private final MemberRepository memberRepository;
  private final Clock clock;

  public CommunityReportService(
      ContentReportRepository reportRepository,
      CommunityPostRepository postRepository,
      CommunityCommentRepository commentRepository,
      MemberRepository memberRepository,
      Clock clock) {
    this.reportRepository = reportRepository;
    this.postRepository = postRepository;
    this.commentRepository = commentRepository;
    this.memberRepository = memberRepository;
    this.clock = clock;
  }

  @Transactional
  public Long report(
      Long reporterId, ReportTargetType targetType, Long targetId, String rawReason) {
    String reason = rawReason == null ? "" : rawReason.strip();
    if (reason.isEmpty()) {
      throw CommunityException.invalidField("reason", "신고 사유를 입력해 주세요.");
    }
    if (reason.length() > MAX_REASON_LENGTH) {
      throw CommunityException.invalidField("reason", "신고 사유는 500자 이하여야 합니다.");
    }

    Long targetOwnerId = findTargetOwner(targetType, targetId);
    if (targetOwnerId.equals(reporterId)) {
      throw new CommunityException(
          HttpStatus.BAD_REQUEST, "CANNOT_REPORT_SELF", "자신의 글·댓글이나 자기 자신은 신고할 수 없습니다.");
    }
    if (reportRepository.existsByTargetTypeAndTargetIdAndReporterId(
        targetType, targetId, reporterId)) {
      throw alreadyReported();
    }
    ContentReport report =
        new ContentReport(targetType, targetId, reporterId, reason, clock.instant());
    try {
      return reportRepository.saveAndFlush(report).getId();
    } catch (DataIntegrityViolationException exception) {
      // 같은 회원의 동시 신고는 (대상 종류, 대상 ID, 신고자) 유니크 키로 막힌다.
      throw alreadyReported();
    }
  }

  /** 신고 대상이 있는지 확인하고 대상의 주인(작성자 또는 회원 자신) ID를 돌려준다. 숨긴 글·댓글은 없는 대상으로 본다. */
  private Long findTargetOwner(ReportTargetType targetType, Long targetId) {
    return switch (targetType) {
      case POST ->
          postRepository
              .findVisibleById(targetId)
              .orElseThrow(CommunityException::postNotFound)
              .getAuthor()
              .getId();
      case COMMENT ->
          commentRepository
              .findById(targetId)
              .filter(comment -> comment.getHiddenAt() == null)
              .orElseThrow(
                  () ->
                      new CommunityException(
                          HttpStatus.NOT_FOUND, "COMMENT_NOT_FOUND", "댓글을 찾을 수 없습니다."))
              .getAuthor()
              .getId();
      case MEMBER ->
          memberRepository
              .findById(targetId)
              .filter(member -> member.getDeletedAt() == null)
              .orElseThrow(CommunityException::memberNotFound)
              .getId();
    };
  }

  private static CommunityException alreadyReported() {
    return new CommunityException(HttpStatus.CONFLICT, "ALREADY_REPORTED", "이미 신고한 대상입니다.");
  }
}
