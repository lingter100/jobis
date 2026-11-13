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
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.auth.service.PasswordPolicy;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 관리자 계정 발급·이용 중지·다시 사용·해지·권한 변경과 첫 관리자 생성 (WF-ADM-01, ADR-0072·0090). 최고 관리자만 호출할 수 있게 보안 설정이
 * 막는다. 이용 중인 최고 관리자는 최소 1명을 유지한다.
 */
@Service
public class AdminAccountService {

  private static final Logger log = LoggerFactory.getLogger(AdminAccountService.class);

  private final MemberRepository memberRepository;
  private final MemberCredentialRepository credentialRepository;
  private final MemberSessionRepository sessionRepository;
  private final AdminProfileRepository profileRepository;
  private final PasswordEncoder passwordEncoder;
  private final InitialPasswordGenerator passwordGenerator;
  private final AdminAuditService auditService;
  private final Clock clock;

  public AdminAccountService(
      MemberRepository memberRepository,
      MemberCredentialRepository credentialRepository,
      MemberSessionRepository sessionRepository,
      AdminProfileRepository profileRepository,
      PasswordEncoder passwordEncoder,
      InitialPasswordGenerator passwordGenerator,
      AdminAuditService auditService,
      Clock clock) {
    this.memberRepository = memberRepository;
    this.credentialRepository = credentialRepository;
    this.sessionRepository = sessionRepository;
    this.profileRepository = profileRepository;
    this.passwordEncoder = passwordEncoder;
    this.passwordGenerator = passwordGenerator;
    this.auditService = auditService;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public List<AdminAccountView> list() {
    List<Member> admins = memberRepository.findByRoleOrderByIdAsc(MemberRole.ADMIN);
    Map<Long, AdminProfile> profiles =
        profileRepository.findAllById(admins.stream().map(Member::getId).toList()).stream()
            .collect(Collectors.toMap(AdminProfile::getMemberId, Function.identity()));
    return admins.stream()
        .map(admin -> AdminAccountView.from(admin, profiles.get(admin.getId())))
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

    String realName = request.realName().trim();
    String department = request.department().trim();
    String workPhone =
        request.workPhone() == null || request.workPhone().isBlank()
            ? null
            : request.workPhone().trim();

    String initialPassword = passwordGenerator.generate();
    Instant now = clock.instant();
    Member admin = createAdmin(email, nickname, initialPassword, now);
    profileRepository.save(
        new AdminProfile(admin, AdminLevel.OPERATOR, realName, department, workPhone, now));
    // 업무 연락처는 감사 로그에 남기지 않는다.
    auditService.record(
        actorId,
        AdminAuditAction.ADMIN_ACCOUNT_CREATE,
        AdminAuditTarget.MEMBER,
        admin.getId().toString(),
        null,
        Map.of(
            "email", email,
            "nickname", nickname,
            "level", AdminLevel.OPERATOR.name(),
            "realName", realName,
            "department", department));
    return new IssuedAdminAccount(admin.getId(), email, nickname, initialPassword);
  }

  /** 일시적인 권한 회수는 이용 중지로 한다. 본인과 마지막 최고 관리자는 중지할 수 없다. */
  @Transactional
  public AdminAccountView suspend(Long actorId, Long targetId, String reason) {
    List<AdminProfile> activeSupers = lockActiveSupers();
    Member target = findAdmin(targetId);
    AdminProfile profile = profileOf(target);
    if (target.getId().equals(actorId)) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST, "SELF_SUSPEND_NOT_ALLOWED", "본인 계정은 이용 중지할 수 없습니다.");
    }
    rejectIfRevoked(profile);
    if (target.getStatus() != MemberStatus.ACTIVE) {
      throw new AdminException(
          HttpStatus.CONFLICT, "ADMIN_ACCOUNT_NOT_ACTIVE", "이미 이용 중지된 관리자 계정입니다.");
    }
    rejectIfLastSuper(profile, activeSupers);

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
    return AdminAccountView.from(target, profile);
  }

  /** 이용 중지한 관리자 계정을 다시 쓰게 한다. 해지한 계정은 되돌릴 수 없다. */
  @Transactional
  public AdminAccountView unsuspend(Long actorId, Long targetId, String reason) {
    Member target = findAdmin(targetId);
    AdminProfile profile = profileOf(target);
    rejectIfRevoked(profile);
    if (target.getStatus() != MemberStatus.SUSPENDED) {
      throw new AdminException(
          HttpStatus.CONFLICT, "ADMIN_ACCOUNT_NOT_SUSPENDED", "이용 중지된 관리자 계정이 아닙니다.");
    }
    target.unsuspend(clock.instant());
    memberRepository.save(target);
    String trimmedReason = reason == null || reason.isBlank() ? null : reason.strip();
    auditService.record(
        actorId,
        AdminAuditAction.MEMBER_UNSUSPEND,
        AdminAuditTarget.MEMBER,
        target.getId().toString(),
        trimmedReason,
        Map.of("status", Map.of("before", "SUSPENDED", "after", "ACTIVE"), "role", "ADMIN"));
    return AdminAccountView.from(target, profile);
  }

  /** 권한 단계를 바꾼다. 본인 권한은 바꿀 수 없고, 마지막 최고 관리자는 운영자로 내릴 수 없다. */
  @Transactional
  public AdminAccountView changeLevel(Long actorId, Long targetId, AdminLevel level) {
    List<AdminProfile> activeSupers = lockActiveSupers();
    Member target = findAdmin(targetId);
    AdminProfile profile = profileOf(target);
    if (target.getId().equals(actorId)) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST, "SELF_LEVEL_CHANGE_NOT_ALLOWED", "본인 계정의 권한은 바꿀 수 없습니다.");
    }
    rejectIfRevoked(profile);
    if (profile.getLevel() == level) {
      return AdminAccountView.from(target, profile);
    }
    if (level == AdminLevel.OPERATOR) {
      rejectIfLastSuper(profile, activeSupers);
    }

    AdminLevel before = profile.getLevel();
    profile.changeLevel(level, clock.instant());
    auditService.record(
        actorId,
        AdminAuditAction.ADMIN_LEVEL_CHANGE,
        AdminAuditTarget.MEMBER,
        target.getId().toString(),
        null,
        Map.of("level", Map.of("before", before.name(), "after", level.name())));
    return AdminAccountView.from(target, profile);
  }

  /**
   * 퇴사·자격 상실로 관리자 계정을 해지한다. 되돌릴 수 없고, 로그인과 기존 세션을 모두 막는다. 본인과 마지막 최고 관리자는 해지할 수 없다.
   */
  @Transactional
  public AdminAccountView revoke(Long actorId, Long targetId, String reason) {
    List<AdminProfile> activeSupers = lockActiveSupers();
    Member target = findAdmin(targetId);
    AdminProfile profile = profileOf(target);
    if (target.getId().equals(actorId)) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST, "SELF_REVOKE_NOT_ALLOWED", "본인 계정은 해지할 수 없습니다.");
    }
    rejectIfRevoked(profile);
    rejectIfLastSuper(profile, activeSupers);

    Instant now = clock.instant();
    String trimmedReason = reason.trim();
    String before = target.getStatus().name();
    if (target.getStatus() == MemberStatus.ACTIVE) {
      target.suspend(trimmedReason, now);
      memberRepository.save(target);
    }
    profile.revoke(now);
    sessionRepository.revokeAllActiveByMemberId(target.getId(), now);
    Map<String, Object> detail = new LinkedHashMap<>();
    detail.put("status", Map.of("before", before, "after", "REVOKED"));
    detail.put("level", profile.getLevel().name());
    auditService.record(
        actorId,
        AdminAuditAction.ADMIN_ACCOUNT_REVOKE,
        AdminAuditTarget.MEMBER,
        target.getId().toString(),
        trimmedReason,
        detail);
    return AdminAccountView.from(target, profile);
  }

  /** 최고 관리자가 관리자 프로필(실명·소속·업무 연락처)을 고친다. 해지된 계정은 고칠 수 없다. */
  @Transactional
  public AdminAccountView updateProfile(
      Long actorId, Long targetId, UpdateAdminProfileRequest request) {
    Member target = findAdmin(targetId);
    AdminProfile profile = profileOf(target);
    rejectIfRevoked(profile);
    String workPhone =
        request.workPhone() == null || request.workPhone().isBlank()
            ? null
            : request.workPhone().trim();
    applyProfile(
        actorId,
        target,
        profile,
        request.realName().trim(),
        request.department().trim(),
        workPhone);
    return AdminAccountView.from(target, profile);
  }

  /**
   * 프로필을 바꾸고 감사 로그를 남긴다. 실명·소속의 변경 전후만 남기고 업무 연락처는 넣지 않는다. 바뀐 것이 없으면 기록하지 않는다. 관리자 내 계정
   * 수정도 이 메서드를 쓴다.
   */
  public void applyProfile(
      Long actorId,
      Member target,
      AdminProfile profile,
      String realName,
      String department,
      String workPhone) {
    Map<String, Object> detail = new LinkedHashMap<>();
    putChange(detail, "realName", profile.getRealName(), realName);
    putChange(detail, "department", profile.getDepartment(), department);
    boolean phoneChanged = !Objects.equals(profile.getWorkPhone(), workPhone);
    if (detail.isEmpty() && !phoneChanged) {
      return;
    }
    if (phoneChanged) {
      detail.put("workPhoneChanged", true);
    }
    profile.updateProfile(realName, department, workPhone, clock.instant());
    auditService.record(
        actorId,
        AdminAuditAction.ADMIN_PROFILE_UPDATE,
        AdminAuditTarget.MEMBER,
        target.getId().toString(),
        null,
        detail);
  }

  private static void putChange(
      Map<String, Object> detail, String field, String before, String after) {
    if (!Objects.equals(before, after)) {
      Map<String, Object> change = new LinkedHashMap<>();
      change.put("before", before);
      change.put("after", after);
      detail.put(field, change);
    }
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

    Instant now = clock.instant();
    Member admin = createAdmin(email, bootstrapNickname(email), initialPassword, now);
    // 첫 관리자는 최고 관리자다. 실명·소속은 발급 화면을 거치지 않아 비워 둔다.
    profileRepository.save(new AdminProfile(admin, AdminLevel.SUPER, null, null, null, now));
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

  private Member findAdmin(Long targetId) {
    return memberRepository
        .findById(targetId)
        .filter(Member::isAdmin)
        .orElseThrow(
            () ->
                new AdminException(
                    HttpStatus.NOT_FOUND, "ADMIN_ACCOUNT_NOT_FOUND", "관리자 계정을 찾을 수 없습니다."));
  }

  /** 프로필 표 도입 전 계정은 마이그레이션에서 채우지만, 빠진 계정이 있으면 운영자로 만든다. */
  public AdminProfile profileOf(Member admin) {
    return profileRepository
        .findById(admin.getId())
        .orElseGet(
            () ->
                profileRepository.save(
                    new AdminProfile(admin, AdminLevel.OPERATOR, null, null, null, clock.instant())));
  }

  private List<AdminProfile> lockActiveSupers() {
    return profileRepository.lockActiveByLevel(AdminLevel.SUPER, MemberStatus.ACTIVE);
  }

  private static void rejectIfRevoked(AdminProfile profile) {
    if (profile.isRevoked()) {
      throw new AdminException(
          HttpStatus.CONFLICT, "ADMIN_ACCOUNT_REVOKED", "해지된 관리자 계정입니다.");
    }
  }

  /** 대상이 이용 중인 최고 관리자이고 그 한 명뿐이면 거부한다. */
  private static void rejectIfLastSuper(AdminProfile target, List<AdminProfile> activeSupers) {
    boolean targetIsActiveSuper =
        activeSupers.stream().anyMatch(p -> p.getMemberId().equals(target.getMemberId()));
    if (targetIsActiveSuper && activeSupers.size() <= 1) {
      throw new AdminException(
          HttpStatus.CONFLICT, "LAST_SUPER_ADMIN", "최고 관리자는 최소 1명이 있어야 합니다.");
    }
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
