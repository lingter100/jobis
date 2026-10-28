package com.jobis.api.admin.account;

import com.jobis.api.admin.AdminException;
import com.jobis.api.admin.audit.AdminAuditAction;
import com.jobis.api.admin.audit.AdminAuditService;
import com.jobis.api.admin.audit.AdminAuditTarget;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberCredential;
import com.jobis.api.auth.domain.MemberRole;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.service.PasswordPolicy;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 관리자 계정 발급·이용 중지와 첫 관리자 생성 (WF-ADM-01, ADR-0071). */
@Service
public class AdminAccountService {

  private static final Logger log = LoggerFactory.getLogger(AdminAccountService.class);

  private final MemberRepository memberRepository;
  private final MemberCredentialRepository credentialRepository;
  private final PasswordEncoder passwordEncoder;
  private final InitialPasswordGenerator passwordGenerator;
  private final AdminAuditService auditService;
  private final Clock clock;

  public AdminAccountService(
      MemberRepository memberRepository,
      MemberCredentialRepository credentialRepository,
      PasswordEncoder passwordEncoder,
      InitialPasswordGenerator passwordGenerator,
      AdminAuditService auditService,
      Clock clock) {
    this.memberRepository = memberRepository;
    this.credentialRepository = credentialRepository;
    this.passwordEncoder = passwordEncoder;
    this.passwordGenerator = passwordGenerator;
    this.auditService = auditService;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public List<AdminAccountView> list() {
    return memberRepository.findByRoleOrderByIdAsc(MemberRole.ADMIN).stream()
        .map(AdminAccountView::from)
        .toList();
  }

  @Transactional
  public IssuedAdminAccount issue(Long actorId, IssueAdminAccountRequest request) {
    String email = normalizeEmail(request.email());
    String nickname = request.name().trim();
    if (nickname.length() < 2 || nickname.length() > 30) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST, "INVALID_NAME", "이름은 공백을 제외하고 2자 이상 30자 이하여야 합니다.");
    }
    if (memberRepository.existsByEmailIgnoreCase(email)) {
      throw new AdminException(HttpStatus.CONFLICT, "EMAIL_ALREADY_EXISTS", "이미 사용 중인 이메일입니다.");
    }
    if (memberRepository.existsByNicknameIgnoreCase(nickname)) {
      throw new AdminException(HttpStatus.CONFLICT, "NICKNAME_ALREADY_EXISTS", "이미 사용 중인 이름입니다.");
    }

    String initialPassword = passwordGenerator.generate();
    Member admin = createAdmin(email, nickname, initialPassword, clock.instant());
    auditService.record(
        actorId,
        AdminAuditAction.ADMIN_ACCOUNT_CREATE,
        AdminAuditTarget.MEMBER,
        admin.getId().toString(),
        null,
        Map.of("email", email, "nickname", nickname));
    return new IssuedAdminAccount(admin.getId(), email, nickname, initialPassword);
  }

  /** 관리자 권한 회수는 그 관리자 계정의 이용 중지로 한다. 관리자가 0명이 되지 않도록 본인은 중지할 수 없다. */
  @Transactional
  public AdminAccountView suspend(Long actorId, Long targetId, String reason) {
    Member target =
        memberRepository
            .findById(targetId)
            .filter(Member::isAdmin)
            .orElseThrow(
                () ->
                    new AdminException(
                        HttpStatus.NOT_FOUND, "ADMIN_ACCOUNT_NOT_FOUND", "관리자 계정을 찾을 수 없습니다."));
    if (target.getId().equals(actorId)) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST, "SELF_SUSPEND_NOT_ALLOWED", "본인 계정은 이용 중지할 수 없습니다.");
    }
    if (target.getStatus() != MemberStatus.ACTIVE) {
      throw new AdminException(
          HttpStatus.CONFLICT, "ADMIN_ACCOUNT_NOT_ACTIVE", "이미 이용 중지된 관리자 계정입니다.");
    }

    String trimmedReason = reason.trim();
    target.suspend(trimmedReason, clock.instant());
    memberRepository.save(target);
    auditService.record(
        actorId,
        AdminAuditAction.ROLE_REVOKE,
        AdminAuditTarget.MEMBER,
        target.getId().toString(),
        trimmedReason,
        Map.of("status", Map.of("before", "ACTIVE", "after", "SUSPENDED")));
    return AdminAccountView.from(target);
  }

  /**
   * 관리자가 한 명도 없을 때만 첫 관리자를 만든다. 같은 이메일의 일반 회원이 있어도 승격하지 않는다. 설정이 잘못되어도 API 시작을 막지 않고
   * 로그로 알린다.
   *
   * @return 새로 만들었으면 true
   */
  @Transactional
  public boolean bootstrap(String rawEmail, String initialPassword) {
    if (memberRepository.existsByRole(MemberRole.ADMIN)) {
      return false;
    }
    if (isBlank(rawEmail) || isBlank(initialPassword)) {
      log.info("관리자가 없지만 첫 관리자 설정(ADMIN_BOOTSTRAP_*)이 비어 있어 만들지 않았습니다.");
      return false;
    }
    String email = normalizeEmail(rawEmail);
    if (memberRepository.existsByEmailIgnoreCase(email)) {
      log.warn("첫 관리자 이메일이 이미 일반 회원으로 가입되어 있어 관리자를 만들지 않았습니다.");
      return false;
    }
    if (!PasswordPolicy.isAcceptable(initialPassword)) {
      log.error("첫 관리자 초기 비밀번호가 비밀번호 규칙에 맞지 않아 관리자를 만들지 않았습니다.");
      return false;
    }

    Member admin =
        createAdmin(email, bootstrapNickname(email), initialPassword, clock.instant());
    auditService.record(
        admin.getId(),
        AdminAuditAction.ADMIN_BOOTSTRAP,
        AdminAuditTarget.MEMBER,
        admin.getId().toString(),
        "첫 관리자 생성",
        Map.of("email", email, "nickname", admin.getNickname()));
    log.info("첫 관리자 계정을 만들었습니다. 첫 로그인 때 비밀번호를 변경해야 합니다.");
    return true;
  }

  private Member createAdmin(String email, String nickname, String rawPassword, Instant now) {
    Member admin = memberRepository.save(Member.issueAdmin(email, nickname, now));
    credentialRepository.save(
        new MemberCredential(admin, passwordEncoder.encode(rawPassword), true, now));
    return admin;
  }

  private String bootstrapNickname(String email) {
    String localPart = email.substring(0, email.indexOf('@'));
    String nickname = localPart.length() > 30 ? localPart.substring(0, 30) : localPart;
    if (nickname.length() < 2 || memberRepository.existsByNicknameIgnoreCase(nickname)) {
      return "관리자";
    }
    return nickname;
  }

  private static String normalizeEmail(String email) {
    return email.trim().toLowerCase(Locale.ROOT);
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }
}
