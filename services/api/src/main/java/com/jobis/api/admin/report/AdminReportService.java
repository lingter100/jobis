package com.jobis.api.admin.report;

import com.jobis.api.admin.AdminException;
import com.jobis.api.admin.audit.AdminAuditAction;
import com.jobis.api.admin.audit.AdminAuditService;
import com.jobis.api.admin.audit.AdminAuditTarget;
import com.jobis.api.admin.member.AdminMemberService;
import com.jobis.api.admin.member.MemberSanctionType;
import com.jobis.api.admin.report.AdminReportViews.Bundle;
import com.jobis.api.admin.report.AdminReportViews.BundlePage;
import com.jobis.api.admin.report.AdminReportViews.Detail;
import com.jobis.api.admin.report.AdminReportViews.Report;
import com.jobis.api.admin.report.AdminReportViews.Target;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.common.privacy.EmailMasking;
import com.jobis.api.community.domain.CommunityComment;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.domain.ContentReport;
import com.jobis.api.community.domain.ReportStatus;
import com.jobis.api.community.domain.ReportTargetType;
import com.jobis.api.community.repository.CommunityCommentRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.repository.ContentReportBundle;
import com.jobis.api.community.repository.ContentReportRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 커뮤니티 신고 처리 (WF-ADM-13). 같은 대상의 접수 신고를 묶어 한 번에 처리한다. 글·댓글은 숨김·복구, 사용자는 이용 정지(WF-ADM-08)로
 * 조치하고, 조치하지 않을 때는 조치 없음으로 닫는다. 숨긴 댓글은 글의 댓글 수에서 빼고 복구하면 다시 더한다. 처리 사유는 감사 로그에 남긴다.
 */
@Service
public class AdminReportService {

  private static final int MAX_PAGE_SIZE = 50;
  private static final int SUMMARY_LENGTH = 80;

  private final ContentReportRepository reportRepository;
  private final CommunityPostRepository postRepository;
  private final CommunityCommentRepository commentRepository;
  private final MemberRepository memberRepository;
  private final AdminMemberService memberService;
  private final AdminAuditService auditService;
  private final Clock clock;

  public AdminReportService(
      ContentReportRepository reportRepository,
      CommunityPostRepository postRepository,
      CommunityCommentRepository commentRepository,
      MemberRepository memberRepository,
      AdminMemberService memberService,
      AdminAuditService auditService,
      Clock clock) {
    this.reportRepository = reportRepository;
    this.postRepository = postRepository;
    this.commentRepository = commentRepository;
    this.memberRepository = memberRepository;
    this.memberService = memberService;
    this.auditService = auditService;
    this.clock = clock;
  }

  /** 상태별 신고 묶음, 마지막 신고 순. */
  @Transactional(readOnly = true)
  public BundlePage list(ReportStatus status, ReportTargetType targetType, int page, int size) {
    PageRequest request =
        PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), MAX_PAGE_SIZE));
    Slice<ContentReportBundle> slice =
        reportRepository.findBundles(
            status == null ? ReportStatus.RECEIVED : status, targetType, request);
    Targets targets = Targets.load(slice.getContent(), this);
    List<Bundle> items =
        slice.getContent().stream()
            .map(
                bundle ->
                    new Bundle(
                        bundle.targetType(),
                        bundle.targetId(),
                        bundle.reportCount(),
                        bundle.firstReportedAt(),
                        bundle.lastReportedAt(),
                        targets.summarize(bundle.targetType(), bundle.targetId())))
            .toList();
    return new BundlePage(items, request.getPageNumber(), request.getPageSize(), slice.hasNext());
  }

  @Transactional(readOnly = true)
  public Detail detail(ReportTargetType targetType, Long targetId) {
    List<ContentReport> reports =
        reportRepository.findByTargetTypeAndTargetIdOrderByCreatedAtDescIdDesc(
            targetType, targetId);
    if (reports.isEmpty()) {
      throw new AdminException(HttpStatus.NOT_FOUND, "REPORT_NOT_FOUND", "신고를 찾을 수 없습니다.");
    }
    Set<Long> memberIds = new HashSet<>();
    for (ContentReport report : reports) {
      memberIds.add(report.getReporterId());
      if (report.getHandledBy() != null) {
        memberIds.add(report.getHandledBy());
      }
    }
    Map<Long, String> nicknames =
        memberRepository.findAllById(memberIds).stream()
            .collect(Collectors.toMap(Member::getId, Member::getNickname));
    List<Report> items =
        reports.stream()
            .map(
                report ->
                    new Report(
                        report.getId(),
                        report.getReporterId(),
                        nicknames.get(report.getReporterId()),
                        report.getReason(),
                        report.getStatus(),
                        report.getCreatedAt(),
                        report.getHandledBy(),
                        report.getHandledBy() == null ? null : nicknames.get(report.getHandledBy()),
                        report.getHandledAt()))
            .toList();
    long pending = items.stream().filter(item -> item.status() == ReportStatus.RECEIVED).count();

    Targets targets =
        Targets.load(List.of(new ContentReportBundle(targetType, targetId, 0L, null, null)), this);
    Target target = targets.summarize(targetType, targetId);
    String body = null;
    String postTitle = null;
    switch (targetType) {
      case POST -> {
        CommunityPost post = targets.posts.get(targetId);
        body = post == null ? null : post.getBody();
      }
      case COMMENT -> {
        CommunityComment comment = targets.comments.get(targetId);
        if (comment != null) {
          body = comment.getBody();
          postTitle = comment.getPost().getTitle();
        }
      }
      case MEMBER -> {}
    }
    return new Detail(targetType, targetId, target, body, postTitle, pending, items);
  }

  /** 글·댓글을 숨기고 접수 신고를 조치 완료로 닫는다. */
  @Transactional
  public Detail hide(Long adminId, ReportTargetType targetType, Long targetId, String reason) {
    long pending = requirePending(targetType, targetId);
    Instant now = clock.instant();
    Map<String, Object> detail = new LinkedHashMap<>();
    switch (targetType) {
      case POST -> {
        CommunityPost post = findPost(targetId);
        requireVisible(post.getHiddenAt());
        post.hide(now);
      }
      case COMMENT -> {
        CommunityComment comment = findComment(targetId);
        requireVisible(comment.getHiddenAt());
        comment.hide(now);
        Long postId = comment.getPost().getId();
        postRepository.decrementCommentCount(postId);
        detail.put("postId", postId);
      }
      case MEMBER -> throw unsupported("사용자 신고는 이용 정지 또는 조치 없음으로 처리해 주세요.");
    }
    detail.put("reports", pending);
    detail.put("hidden", Map.of("before", false, "after", true));
    audit(adminId, AdminAuditAction.REPORT_HIDE, targetType, targetId, reason, detail);
    reportRepository.handleReceived(targetType, targetId, ReportStatus.RESOLVED, adminId, now);
    return detail(targetType, targetId);
  }

  /** 숨긴 글·댓글을 다시 보이게 한다. 신고 처리 상태는 바꾸지 않는다. */
  @Transactional
  public Detail restore(Long adminId, ReportTargetType targetType, Long targetId, String reason) {
    requireReported(targetType, targetId);
    Instant now = clock.instant();
    Map<String, Object> detail = new LinkedHashMap<>();
    switch (targetType) {
      case POST -> {
        CommunityPost post = findPost(targetId);
        requireHidden(post.getHiddenAt());
        post.restore(now);
      }
      case COMMENT -> {
        CommunityComment comment = findComment(targetId);
        requireHidden(comment.getHiddenAt());
        comment.restore(now);
        Long postId = comment.getPost().getId();
        postRepository.incrementCommentCount(postId);
        detail.put("postId", postId);
      }
      case MEMBER -> throw unsupported("사용자는 회원 관리에서 정지를 해제해 주세요.");
    }
    detail.put("hidden", Map.of("before", true, "after", false));
    audit(adminId, AdminAuditAction.REPORT_RESTORE, targetType, targetId, reason, detail);
    return detail(targetType, targetId);
  }

  /**
   * 신고된 사용자에게 경고·정지를 주고 접수 신고를 조치 완료로 닫는다. 감사 로그는 MEMBER_WARN 또는 MEMBER_SUSPEND 하나다. 경고는 글·댓글을
   * 숨기지 않는다 (ADR-0087).
   */
  @Transactional
  public Detail suspendMember(
      Long adminId, Long memberId, MemberSanctionType type, String reason) {
    long pending = requirePending(ReportTargetType.MEMBER, memberId);
    memberService.suspend(adminId, memberId, type, reason, Map.of("reports", pending));
    reportRepository.handleReceived(
        ReportTargetType.MEMBER, memberId, ReportStatus.RESOLVED, adminId, clock.instant());
    return detail(ReportTargetType.MEMBER, memberId);
  }

  /** 조치하지 않고 접수 신고를 닫는다. 이미 다른 경로로 숨기거나 정지한 대상도 이것으로 정리한다. */
  @Transactional
  public Detail reject(Long adminId, ReportTargetType targetType, Long targetId, String reason) {
    long pending = requirePending(targetType, targetId);
    audit(
        adminId,
        AdminAuditAction.REPORT_REJECT,
        targetType,
        targetId,
        reason,
        Map.of("reports", pending));
    reportRepository.handleReceived(
        targetType, targetId, ReportStatus.REJECTED, adminId, clock.instant());
    return detail(targetType, targetId);
  }

  private long requirePending(ReportTargetType targetType, Long targetId) {
    requireReported(targetType, targetId);
    long pending =
        reportRepository.countByTargetTypeAndTargetIdAndStatus(
            targetType, targetId, ReportStatus.RECEIVED);
    if (pending == 0) {
      throw new AdminException(
          HttpStatus.CONFLICT, "NO_PENDING_REPORTS", "처리할 접수 신고가 없습니다.");
    }
    return pending;
  }

  private void requireReported(ReportTargetType targetType, Long targetId) {
    if (reportRepository.findByTargetTypeAndTargetIdOrderByCreatedAtDescIdDesc(targetType, targetId)
        .isEmpty()) {
      throw new AdminException(HttpStatus.NOT_FOUND, "REPORT_NOT_FOUND", "신고를 찾을 수 없습니다.");
    }
  }

  private static void requireVisible(Instant hiddenAt) {
    if (hiddenAt != null) {
      throw new AdminException(
          HttpStatus.CONFLICT, "ALREADY_HIDDEN", "이미 숨긴 대상입니다. 남은 신고는 조치 없음으로 정리해 주세요.");
    }
  }

  private static void requireHidden(Instant hiddenAt) {
    if (hiddenAt == null) {
      throw new AdminException(HttpStatus.CONFLICT, "NOT_HIDDEN", "숨긴 대상이 아닙니다.");
    }
  }

  private static AdminException unsupported(String message) {
    return new AdminException(HttpStatus.BAD_REQUEST, "REPORT_ACTION_NOT_SUPPORTED", message);
  }

  private CommunityPost findPost(Long id) {
    return postRepository.findById(id).orElseThrow(AdminReportService::targetNotFound);
  }

  private CommunityComment findComment(Long id) {
    return commentRepository.findById(id).orElseThrow(AdminReportService::targetNotFound);
  }

  private static AdminException targetNotFound() {
    return new AdminException(
        HttpStatus.NOT_FOUND, "REPORT_TARGET_NOT_FOUND", "신고 대상을 찾을 수 없습니다.");
  }

  private void audit(
      Long adminId,
      AdminAuditAction action,
      ReportTargetType targetType,
      Long targetId,
      String reason,
      Map<String, Object> detail) {
    AdminAuditTarget auditTarget =
        switch (targetType) {
          case POST -> AdminAuditTarget.COMMUNITY_POST;
          case COMMENT -> AdminAuditTarget.COMMUNITY_COMMENT;
          case MEMBER -> AdminAuditTarget.MEMBER;
        };
    auditService.record(
        adminId, action, auditTarget, targetId.toString(), reason.strip(), detail);
  }

  /** 묶음 목록의 대상을 종류별로 한 번씩 읽어 둔다. */
  private record Targets(
      Map<Long, CommunityPost> posts,
      Map<Long, CommunityComment> comments,
      Map<Long, Member> members) {

    static Targets load(List<ContentReportBundle> bundles, AdminReportService service) {
      Map<Long, CommunityPost> posts =
          service.postRepository.findAllById(ids(bundles, ReportTargetType.POST)).stream()
              .collect(Collectors.toMap(CommunityPost::getId, Function.identity()));
      Map<Long, CommunityComment> comments =
          service.commentRepository.findAllById(ids(bundles, ReportTargetType.COMMENT)).stream()
              .collect(Collectors.toMap(CommunityComment::getId, Function.identity()));
      Set<Long> memberIds = new HashSet<>(ids(bundles, ReportTargetType.MEMBER));
      posts.values().forEach(post -> memberIds.add(post.getAuthor().getId()));
      comments.values().forEach(comment -> memberIds.add(comment.getAuthor().getId()));
      Map<Long, Member> members =
          service.memberRepository.findAllById(memberIds).stream()
              .collect(Collectors.toMap(Member::getId, Function.identity()));
      return new Targets(posts, comments, members);
    }

    private static Set<Long> ids(List<ContentReportBundle> bundles, ReportTargetType type) {
      return bundles.stream()
          .filter(bundle -> bundle.targetType() == type)
          .map(ContentReportBundle::targetId)
          .collect(Collectors.toSet());
    }

    Target summarize(ReportTargetType type, Long id) {
      return switch (type) {
        case POST -> {
          CommunityPost post = posts.get(id);
          yield post == null
              ? missing()
              : target(
                  post.getTitle(),
                  id,
                  post.getAuthor().getId(),
                  post.getHiddenAt() != null,
                  post.getAuthorDeletedAt() != null);
        }
        case COMMENT -> {
          CommunityComment comment = comments.get(id);
          yield comment == null
              ? missing()
              : target(
                  excerpt(comment.getBody()),
                  comment.getPost().getId(),
                  comment.getAuthor().getId(),
                  comment.getHiddenAt() != null,
                  comment.getPost().getAuthorDeletedAt() != null);
        }
        case MEMBER -> {
          Member member = members.get(id);
          yield member == null ? missing() : target(member.getNickname(), null, id, false, false);
        }
      };
    }

    private Target target(
        String summary, Long postId, Long memberId, boolean hidden, boolean authorDeleted) {
      Member member = members.get(memberId);
      return new Target(
          true,
          summary,
          postId,
          memberId,
          member == null ? null : member.getNickname(),
          // 회원 관리와 같이 가린 이메일만 준다. 전체 이메일은 회원 이메일 보기 API로 본다 (ADR-0087).
          member == null ? null : EmailMasking.mask(member.getEmail()),
          member == null ? null : member.getStatus().name(),
          hidden,
          authorDeleted);
    }

    private static Target missing() {
      return new Target(false, null, null, null, null, null, null, false, false);
    }

    private static String excerpt(String body) {
      String flat = body.strip().replaceAll("\\s+", " ");
      return flat.length() <= SUMMARY_LENGTH ? flat : flat.substring(0, SUMMARY_LENGTH) + "…";
    }
  }
}
