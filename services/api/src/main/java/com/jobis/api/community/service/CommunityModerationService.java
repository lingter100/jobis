package com.jobis.api.community.service;

import com.jobis.api.admin.audit.AdminAuditAction;
import com.jobis.api.admin.audit.AdminAuditService;
import com.jobis.api.admin.audit.AdminAuditTarget;
import com.jobis.api.community.domain.CommunityComment;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.domain.ReportStatus;
import com.jobis.api.community.domain.ReportTargetType;
import com.jobis.api.community.repository.CommunityCommentRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.repository.ContentReportRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 이용 정지에 따른 커뮤니티 조치. 정지한 회원의 글·댓글 중 접수 신고가 있는 것만 숨기고 그 신고를 조치 완료로 닫는다. 신고가 없는 글·댓글은
 * 그대로 둔다. 정지를 해제해도 자동으로 복구하지 않으며, 관리자가 신고 관리에서 하나씩 복구한다 (요구사항 5.14.1절).
 */
@Service
public class CommunityModerationService {

  static final String SUSPENSION_REASON = "이용 정지에 따른 숨김";

  private final CommunityPostRepository postRepository;
  private final CommunityCommentRepository commentRepository;
  private final ContentReportRepository reportRepository;
  private final AdminAuditService auditService;
  private final Clock clock;

  public CommunityModerationService(
      CommunityPostRepository postRepository,
      CommunityCommentRepository commentRepository,
      ContentReportRepository reportRepository,
      AdminAuditService auditService,
      Clock clock) {
    this.postRepository = postRepository;
    this.commentRepository = commentRepository;
    this.reportRepository = reportRepository;
    this.auditService = auditService;
    this.clock = clock;
  }

  /** 이번에 숨긴 글·댓글 수. 정지 감사 로그에 함께 남긴다. */
  public record HiddenContent(int hiddenPosts, int hiddenComments) {}

  /**
   * 정지 처리와 같은 트랜잭션에서 호출한다. 숨긴 글·댓글마다 REPORT_HIDE 감사 로그를 남긴다. 이미 숨긴 글·댓글은 숨기지 않고 남은 접수 신고만
   * 닫는다.
   */
  @Transactional(propagation = Propagation.MANDATORY)
  public HiddenContent hideReportedContentOf(Long adminId, Long memberId) {
    Instant now = clock.instant();
    List<CommunityPost> posts = postRepository.findWithReceivedReportsByAuthor(memberId);
    List<CommunityComment> comments = commentRepository.findWithReceivedReportsByAuthor(memberId);

    // 아래 수정 쿼리가 영속성 컨텍스트를 비우므로 엔티티 숨김과 ID 수집을 먼저 끝낸다.
    List<CommunityPost> visiblePosts =
        posts.stream().filter(post -> post.getHiddenAt() == null).toList();
    List<Long> hiddenPostIds = visiblePosts.stream().map(CommunityPost::getId).toList();
    visiblePosts.forEach(post -> post.hide(now));
    List<CommunityComment> visibleComments =
        comments.stream().filter(comment -> comment.getHiddenAt() == null).toList();
    Map<Long, Long> hiddenCommentPostIds = new LinkedHashMap<>();
    visibleComments.forEach(
        comment -> hiddenCommentPostIds.put(comment.getId(), comment.getPost().getId()));
    visibleComments.forEach(comment -> comment.hide(now));
    List<Long> allPostIds = posts.stream().map(CommunityPost::getId).toList();
    List<Long> allCommentIds = comments.stream().map(CommunityComment::getId).toList();

    for (Long postId : allPostIds) {
      int reports = resolve(ReportTargetType.POST, postId, adminId, now);
      if (hiddenPostIds.contains(postId)) {
        audit(adminId, AdminAuditTarget.COMMUNITY_POST, postId, memberId, reports, null);
      }
    }
    for (Long commentId : allCommentIds) {
      int reports = resolve(ReportTargetType.COMMENT, commentId, adminId, now);
      Long postId = hiddenCommentPostIds.get(commentId);
      if (postId != null) {
        postRepository.decrementCommentCount(postId);
        audit(adminId, AdminAuditTarget.COMMUNITY_COMMENT, commentId, memberId, reports, postId);
      }
    }
    return new HiddenContent(hiddenPostIds.size(), hiddenCommentPostIds.size());
  }

  private int resolve(ReportTargetType targetType, Long targetId, Long adminId, Instant now) {
    return reportRepository.handleReceived(
        targetType, targetId, ReportStatus.RESOLVED, adminId, now);
  }

  private void audit(
      Long adminId,
      AdminAuditTarget target,
      Long targetId,
      Long memberId,
      int reports,
      Long postId) {
    Map<String, Object> detail = new LinkedHashMap<>();
    if (postId != null) {
      detail.put("postId", postId);
    }
    detail.put("reports", reports);
    detail.put("hidden", Map.of("before", false, "after", true));
    detail.put("bySuspension", true);
    detail.put("memberId", memberId);
    auditService.record(
        adminId,
        AdminAuditAction.REPORT_HIDE,
        target,
        targetId.toString(),
        SUSPENSION_REASON,
        detail);
  }
}
