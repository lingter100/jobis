package com.jobis.api.admin.member;

import com.jobis.api.admin.AdminException;
import com.jobis.api.admin.audit.AdminAuditAction;
import com.jobis.api.admin.audit.AdminAuditService;
import com.jobis.api.admin.audit.AdminAuditTarget;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberRole;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.community.service.CommunityModerationService;
import com.jobis.api.community.service.CommunityModerationService.HiddenContent;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 회원 목록과 이용 정지·해제 (WF-ADM-08). 정지된 회원은 로그인과 기존 세션이 막힌다(인증 필터의 상태 검사). 관리자 계정의 정지는 관리자 계정
 * 화면의 이용 중지(ROLE_REVOKE)로 하고, 해제는 일반 회원과 같은 API를 쓴다.
 */
@Service
public class AdminMemberService {

  private static final int MAX_PAGE_SIZE = 50;

  private final MemberRepository memberRepository;
  private final AdminAuditService auditService;
  private final CommunityModerationService moderationService;
  private final Clock clock;

  public AdminMemberService(
      MemberRepository memberRepository,
      AdminAuditService auditService,
      CommunityModerationService moderationService,
      Clock clock) {
    this.memberRepository = memberRepository;
    this.auditService = auditService;
    this.moderationService = moderationService;
    this.clock = clock;
  }

  /** 일반 회원만 보여준다. 관리자 계정은 관리자 계정 목록에서 다룬다. */
  @Transactional(readOnly = true)
  public AdminMemberPage search(String query, MemberStatus status, int page, int size) {
    PageRequest request =
        PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), MAX_PAGE_SIZE));
    String pattern =
        query == null || query.isBlank()
            ? null
            : "%" + escapeLike(query.strip().toLowerCase(Locale.ROOT)) + "%";
    Slice<Member> slice =
        memberRepository.searchForAdmin(MemberRole.USER, status, pattern, request);
    return new AdminMemberPage(
        slice.map(AdminMemberView::from).getContent(),
        request.getPageNumber(),
        request.getPageSize(),
        slice.hasNext());
  }

  @Transactional(readOnly = true)
  public AdminMemberView get(Long memberId) {
    return AdminMemberView.from(find(memberId));
  }

  @Transactional
  public AdminMemberView suspend(Long adminId, Long memberId, String reason) {
    return suspend(adminId, memberId, reason, Map.of());
  }

  /**
   * 정지와 함께 그 회원의 신고 접수된 커뮤니티 글·댓글을 숨긴다. 회원 관리와 신고 관리의 정지가 모두 이 메서드를 거친다.
   *
   * @param extraDetail 감사 로그 변경 내용에 더할 값. 신고 처리에서 정지할 때 처리한 신고 수를 남긴다
   */
  @Transactional
  public AdminMemberView suspend(
      Long adminId, Long memberId, String reason, Map<String, Object> extraDetail) {
    Member member = find(memberId);
    if (member.isAdmin()) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST,
          "ADMIN_ACCOUNT_USE_ACCOUNT_SCREEN",
          "관리자 계정은 관리자 계정 화면에서 이용 중지해 주세요.");
    }
    if (member.getStatus() != MemberStatus.ACTIVE) {
      throw new AdminException(
          HttpStatus.CONFLICT, "MEMBER_NOT_ACTIVE", "이미 정지되었거나 탈퇴한 회원입니다.");
    }
    String trimmed = reason.strip();
    member.suspend(trimmed, clock.instant());
    HiddenContent hidden = moderationService.hideReportedContentOf(adminId, member.getId());
    Map<String, Object> detail = new LinkedHashMap<>(extraDetail);
    detail.put("hiddenPosts", hidden.hiddenPosts());
    detail.put("hiddenComments", hidden.hiddenComments());
    record(
        adminId, AdminAuditAction.MEMBER_SUSPEND, member, "ACTIVE", "SUSPENDED", trimmed, detail);
    return AdminMemberView.from(member);
  }

  /** 정지된 일반 회원을 다시 쓸 수 있게 한다. 관리자 계정은 최고 관리자가 관리자 계정 화면에서 다시 사용한다 (ADR-0086). */
  @Transactional
  public AdminMemberView unsuspend(Long adminId, Long memberId, String reason) {
    Member member = find(memberId);
    if (member.isAdmin()) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST,
          "ADMIN_ACCOUNT_USE_ACCOUNT_SCREEN",
          "관리자 계정은 관리자 계정 화면에서 다시 사용해 주세요.");
    }
    if (member.getStatus() != MemberStatus.SUSPENDED) {
      throw new AdminException(
          HttpStatus.CONFLICT, "MEMBER_NOT_SUSPENDED", "정지된 회원이 아닙니다.");
    }
    Instant now = clock.instant();
    member.unsuspend(now);
    String trimmed = reason == null || reason.isBlank() ? null : reason.strip();
    record(
        adminId,
        AdminAuditAction.MEMBER_UNSUSPEND,
        member,
        "SUSPENDED",
        "ACTIVE",
        trimmed,
        Map.of());
    return AdminMemberView.from(member);
  }

  private void record(
      Long adminId,
      AdminAuditAction action,
      Member member,
      String before,
      String after,
      String reason,
      Map<String, Object> extraDetail) {
    Map<String, Object> detail = new LinkedHashMap<>();
    detail.put("status", Map.of("before", before, "after", after));
    detail.put("role", member.getRole().name());
    detail.putAll(extraDetail);
    auditService.record(
        adminId, action, AdminAuditTarget.MEMBER, member.getId().toString(), reason, detail);
  }

  private Member find(Long memberId) {
    return memberRepository
        .findById(memberId)
        .orElseThrow(
            () -> new AdminException(HttpStatus.NOT_FOUND, "MEMBER_NOT_FOUND", "회원을 찾을 수 없습니다."));
  }

  /** 검색어의 %, _를 글자로 취급한다. */
  private static String escapeLike(String value) {
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
  }
}
