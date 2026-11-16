package com.jobis.api.auth.service;

import com.jobis.api.admin.account.AdminProfileRepository;
import com.jobis.api.admin.member.MemberSanctionService;
import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberIdentity;
import com.jobis.api.auth.domain.MemberCredential;
import com.jobis.api.auth.domain.MemberOAuthIdentity;
import com.jobis.api.auth.domain.MemberRole;
import com.jobis.api.auth.domain.MemberSession;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.domain.OAuthProvider;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.google.GoogleIdTokenVerifier;
import com.jobis.api.auth.google.GoogleIdentity;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberPasswordResetRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.auth.web.GoogleAuthRequest;
import com.jobis.api.auth.web.LoginRequest;
import com.jobis.api.auth.web.SignupRequest;
import com.jobis.api.common.privacy.PersonalDataCipher;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

  private final MemberRepository memberRepository;
  private final MemberCredentialRepository credentialRepository;
  private final MemberOAuthIdentityRepository oauthIdentityRepository;
  private final MemberSessionRepository sessionRepository;
  private final MemberPasswordResetRepository passwordResetRepository;
  private final PasswordEncoder passwordEncoder;
  private final SessionTokenService tokenService;
  private final AuthProperties properties;
  private final Clock clock;
  private final GoogleIdTokenVerifier googleIdTokenVerifier;
  private final SignupEmailVerificationService signupEmailVerificationService;
  private final AdminProfileRepository adminProfileRepository;
  private final MemberSanctionService sanctionService;
  private final PersonalDataCipher personalDataCipher;
  private final LoginRateLimiter loginRateLimiter;
  private final String dummyPasswordHash;

  public AuthService(
      MemberRepository memberRepository,
      MemberCredentialRepository credentialRepository,
      MemberOAuthIdentityRepository oauthIdentityRepository,
      MemberSessionRepository sessionRepository,
      MemberPasswordResetRepository passwordResetRepository,
      PasswordEncoder passwordEncoder,
      SessionTokenService tokenService,
      AuthProperties properties,
      Clock clock,
      GoogleIdTokenVerifier googleIdTokenVerifier,
      SignupEmailVerificationService signupEmailVerificationService,
      AdminProfileRepository adminProfileRepository,
      MemberSanctionService sanctionService,
      PersonalDataCipher personalDataCipher,
      LoginRateLimiter loginRateLimiter) {
    this.memberRepository = memberRepository;
    this.credentialRepository = credentialRepository;
    this.oauthIdentityRepository = oauthIdentityRepository;
    this.sessionRepository = sessionRepository;
    this.passwordResetRepository = passwordResetRepository;
    this.passwordEncoder = passwordEncoder;
    this.tokenService = tokenService;
    this.properties = properties;
    this.clock = clock;
    this.googleIdTokenVerifier = googleIdTokenVerifier;
    this.signupEmailVerificationService = signupEmailVerificationService;
    this.adminProfileRepository = adminProfileRepository;
    this.sanctionService = sanctionService;
    this.personalDataCipher = personalDataCipher;
    this.loginRateLimiter = loginRateLimiter;
    this.dummyPasswordHash = passwordEncoder.encode("not-a-real-jobis-password");
  }

  @Transactional
  public AuthResult signup(SignupRequest request, String browserLabel) {
    String email = normalizeEmail(request.email());
    String nickname = request.nickname().trim();
    PasswordPolicy.validate(request.password());
    if (nickname.length() < 2 || nickname.length() > 30) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST, "INVALID_NICKNAME", "닉네임은 공백을 제외하고 2자 이상 30자 이하여야 합니다.");
    }
    MemberIdentity memberIdentity =
        MemberIdentity.ofOptional(request.realName(), request.phoneNumber());

    if (memberRepository.existsByEmailIgnoreCase(email)) {
      throw new AuthException(HttpStatus.CONFLICT, "EMAIL_ALREADY_EXISTS", "이미 가입된 이메일입니다.");
    }
    if (memberRepository.existsByNicknameIgnoreCase(nickname)) {
      throw new AuthException(HttpStatus.CONFLICT, "NICKNAME_ALREADY_EXISTS", "이미 사용 중인 닉네임입니다.");
    }

    Instant now = clock.instant();
    boolean emailVerified =
        signupEmailVerificationService.verifyForSignup(
            email, request.emailVerificationToken(), now);
    Member member = new Member(email, nickname, now);
    if (memberIdentity != null) {
      member.updateIdentity(
          memberIdentity, personalDataCipher.phoneHash(memberIdentity.phoneNumber()), now);
    }
    member = memberRepository.save(member);
    if (emailVerified) member.markEmailVerified(now);
    credentialRepository.save(
        new MemberCredential(member, passwordEncoder.encode(request.password()), now));
    return issueSession(member, browserLabel, now);
  }

  /** 일반 로그인. 발급한 관리자 계정은 관리자 로그인으로만 들어온다 (ADR-0072). */
  @Transactional(
      noRollbackFor = {
        AuthException.class
      })
  public AuthResult login(LoginRequest request, String browserLabel, String remoteAddress) {
    return passwordLogin(request, browserLabel, remoteAddress, MemberRole.USER);
  }

  /** 관리자 로그인. 관리자 계정만 세션을 받는다. */
  @Transactional(
      noRollbackFor = {
        AuthException.class
      })
  public AuthResult adminLogin(LoginRequest request, String browserLabel, String remoteAddress) {
    return passwordLogin(request, browserLabel, remoteAddress, MemberRole.ADMIN);
  }

  /**
   * 없는 이메일·틀린 비밀번호·잠긴 계정·비밀번호가 없는 계정을 모두 같은 응답과 비슷한 처리 시간으로 거절해 가입 여부가
   * 드러나지 않게 한다 (ADR-0164). 실패는 접속 주소에도 기록한다.
   */
  private AuthResult passwordLogin(
      LoginRequest request, String browserLabel, String remoteAddress, MemberRole role) {
    loginRateLimiter.ensureAllowed(remoteAddress);
    String email = normalizeEmail(request.email());
    if (request.password().getBytes(StandardCharsets.UTF_8).length > 72) {
      passwordEncoder.matches("not-a-real-jobis-password", dummyPasswordHash);
      throw loginFailed(remoteAddress);
    }
    Optional<Member> foundMember = memberRepository.findByEmailIgnoreCase(email);
    if (foundMember.isEmpty()) {
      passwordEncoder.matches(request.password(), dummyPasswordHash);
      throw loginFailed(remoteAddress);
    }

    Member member = foundMember.get();
    Optional<MemberCredential> foundCredential =
        credentialRepository.findByMemberIdForUpdate(member.getId());
    if (foundCredential.isEmpty()) {
      // Google로만 가입해 비밀번호가 없는 계정
      passwordEncoder.matches(request.password(), dummyPasswordHash);
      throw loginFailed(remoteAddress);
    }
    MemberCredential credential = foundCredential.get();
    Instant now = clock.instant();

    if (credential.getLockedUntil() != null && credential.getLockedUntil().isAfter(now)) {
      // 잠긴 동안에는 맞는 비밀번호도 거절한다. 실패 횟수와 잠금 시각은 늘리지 않는다.
      passwordEncoder.matches(request.password(), dummyPasswordHash);
      throw loginFailed(remoteAddress);
    }

    if (!passwordEncoder.matches(request.password(), credential.getPasswordHash())) {
      credential.recordFailure(
          properties.loginMaxFailures(), now, now.plus(properties.loginLockDuration()));
      credentialRepository.save(credential);
      throw loginFailed(remoteAddress);
    }

    ensureAvailable(member);

    // 비밀번호가 맞은 경우에만 계정 종류를 알려 줘 이메일 존재 여부가 드러나지 않게 한다.
    credential.clearFailures(now);
    credentialRepository.save(credential);
    if (member.getRole() != role) {
      throw role == MemberRole.USER ? adminLoginRequired() : adminAccountRequired();
    }
    return issueSession(member, browserLabel, now, credential.isPasswordChangeRequired());
  }

  /**
   * 현재 비밀번호를 확인한 뒤 바꾼다. 발급한 초기 비밀번호의 변경 필요 표시도 함께 지운다. 지금 쓰는 세션은 유지하고 같은 계정의
   * 다른 세션은 모두 폐기한다. 현재 세션 토큰을 알 수 없으면 모든 세션을 폐기한다.
   */
  @Transactional(
      noRollbackFor = {
        AuthException.class
      })
  public void changeAdminPassword(
      Long memberId, String currentPassword, String newPassword, String currentSessionToken) {
    Member member =
        memberRepository
            .findById(memberId)
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.UNAUTHORIZED,
                        "AUTHENTICATION_REQUIRED",
                        "로그인이 필요합니다."));
    ensureAvailable(member);
    Instant now = clock.instant();
    reauthenticatePassword(member, currentPassword, now);
    PasswordPolicy.validate(newPassword);

    MemberCredential credential =
        credentialRepository.findByMemberIdForUpdate(memberId).orElseThrow();
    if (passwordEncoder.matches(newPassword, credential.getPasswordHash())) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST, "PASSWORD_REUSED", "현재 비밀번호와 다른 비밀번호를 입력해 주세요.");
    }
    credential.changePassword(passwordEncoder.encode(newPassword), now);
    credentialRepository.save(credential);
    // 비밀번호 재설정과 같은 자격 잠금 안에서 예전 링크도 폐기해 변경 뒤 재사용을 막는다.
    passwordResetRepository.invalidateUnusedByMemberId(memberId, now);
    if (currentSessionToken == null || currentSessionToken.isBlank()) {
      sessionRepository.revokeAllActiveByMemberId(memberId, now);
    } else {
      sessionRepository.revokeOtherActiveByMemberId(
          memberId, tokenService.hash(currentSessionToken), now);
    }
  }

  @Transactional
  public AuthResult googleAuthenticate(GoogleAuthRequest request, String browserLabel) {
    GoogleIdentity google = googleIdTokenVerifier.verify(request.credential());
    String googleEmail = normalizeEmail(google.email());
    Instant now = clock.instant();

    Optional<MemberOAuthIdentity> existingIdentity =
        oauthIdentityRepository.findByProviderAndProviderSubject(
            OAuthProvider.GOOGLE, google.subject());
    if (existingIdentity.isPresent()) {
      MemberOAuthIdentity identity = existingIdentity.get();
      Member member = identity.getMember();
      ensureAvailable(member);
      if (member.isAdmin()) {
        throw adminLoginRequired();
      }
      identity.recordLogin(googleEmail, now);
      if (googleEmail.equalsIgnoreCase(member.getEmail())) member.markEmailVerified(now);
      oauthIdentityRepository.save(identity);
      return issueSession(member, browserLabel, now);
    }

    if (memberRepository.existsByEmailIgnoreCase(googleEmail)) {
      throw new AuthException(
          HttpStatus.CONFLICT,
          "GOOGLE_ACCOUNT_LINK_REQUIRED",
          "같은 이메일의 계정이 있습니다. 비밀번호로 로그인한 뒤 Google 계정을 연결해 주세요.");
    }
    if (!request.signup()) {
      throw new AuthException(
          HttpStatus.CONFLICT,
          "GOOGLE_SIGNUP_REQUIRED",
          "가입된 Google 계정이 없습니다. 회원가입에서 필수 동의 후 계속해 주세요.");
    }

    String nickname = request.nickname() == null ? "" : request.nickname().trim();
    validateGoogleSignup(nickname, request.termsAgreed(), request.privacyAgreed());
    MemberIdentity memberIdentity =
        MemberIdentity.ofOptional(request.realName(), request.phoneNumber());
    if (memberRepository.existsByNicknameIgnoreCase(nickname)) {
      throw new AuthException(
          HttpStatus.CONFLICT, "NICKNAME_ALREADY_EXISTS", "이미 사용 중인 닉네임입니다.");
    }

    Member member = new Member(googleEmail, nickname, now);
    if (memberIdentity != null) {
      member.updateIdentity(
          memberIdentity, personalDataCipher.phoneHash(memberIdentity.phoneNumber()), now);
    }
    member.markEmailVerified(now);
    member = memberRepository.save(member);
    oauthIdentityRepository.save(
        new MemberOAuthIdentity(
            member, OAuthProvider.GOOGLE, google.subject(), googleEmail, now));
    return issueSession(member, browserLabel, now);
  }

  @Transactional(
      noRollbackFor = {
        AuthException.class
      })
  public void linkGoogle(Long memberId, String credential, String password) {
    Member member =
        memberRepository
            .findById(memberId)
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.UNAUTHORIZED,
                        "AUTHENTICATION_REQUIRED",
                        "로그인이 필요합니다."));
    ensureAvailable(member);
    if (member.isAdmin()) {
      throw new AuthException(
          HttpStatus.FORBIDDEN, "GOOGLE_LINK_NOT_ALLOWED", "관리자 계정은 Google 계정을 연결할 수 없습니다.");
    }
    Instant now = clock.instant();
    reauthenticatePassword(member, password, now);

    GoogleIdentity google = googleIdTokenVerifier.verify(credential);
    String googleEmail = normalizeEmail(google.email());

    Optional<MemberOAuthIdentity> subjectIdentity =
        oauthIdentityRepository.findByProviderAndProviderSubject(
            OAuthProvider.GOOGLE, google.subject());
    if (subjectIdentity.isPresent()
        && !subjectIdentity.get().getMember().getId().equals(member.getId())) {
      throw new AuthException(
          HttpStatus.CONFLICT,
          "GOOGLE_IDENTITY_ALREADY_LINKED",
          "이 Google 계정은 다른 Jobis 계정에 연결되어 있습니다.");
    }

    Optional<MemberOAuthIdentity> memberIdentity =
        oauthIdentityRepository.findByMemberIdAndProvider(memberId, OAuthProvider.GOOGLE);
    if (memberIdentity.isPresent()) {
      MemberOAuthIdentity identity = memberIdentity.get();
      if (!identity.getProviderSubject().equals(google.subject())) {
        throw new AuthException(
            HttpStatus.CONFLICT,
            "GOOGLE_IDENTITY_REPLACEMENT_NOT_ALLOWED",
            "이미 다른 Google 계정이 연결되어 있습니다.");
      }
      identity.recordLogin(googleEmail, now);
      if (googleEmail.equalsIgnoreCase(member.getEmail())) member.markEmailVerified(now);
      oauthIdentityRepository.save(identity);
      return;
    }

    oauthIdentityRepository.save(
        new MemberOAuthIdentity(
            member, OAuthProvider.GOOGLE, google.subject(), googleEmail, now));
    if (googleEmail.equalsIgnoreCase(member.getEmail())) member.markEmailVerified(now);
  }

  @Transactional(readOnly = true)
  public boolean isGoogleConnected(Long memberId) {
    return oauthIdentityRepository
        .findByMemberIdAndProvider(memberId, OAuthProvider.GOOGLE)
        .isPresent();
  }

  @Transactional(
      noRollbackFor = {
        AuthException.class
      })
  public void changePassword(Long memberId, String currentPassword, String newPassword) {
    Member member =
        memberRepository
            .findById(memberId)
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.UNAUTHORIZED,
                        "AUTHENTICATION_REQUIRED",
                        "로그인이 필요합니다."));
    ensureAvailable(member);
    Instant now = clock.instant();
    reauthenticatePassword(member, currentPassword, now);
    PasswordPolicy.validate(newPassword);
    MemberCredential credential =
        credentialRepository
            .findByMemberIdForUpdate(memberId)
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.BAD_REQUEST,
                        "PASSWORD_CHANGE_UNAVAILABLE",
                        "비밀번호가 없는 계정입니다."));
    if (passwordEncoder.matches(newPassword, credential.getPasswordHash())) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "PASSWORD_UNCHANGED",
          "새 비밀번호는 현재 비밀번호와 다르게 입력해 주세요.");
    }
    credential.changePassword(passwordEncoder.encode(newPassword), now);
    credentialRepository.save(credential);
    // 세션 폐기만으로는 이미 발급된 재설정 링크가 차단되지 않는다.
    passwordResetRepository.invalidateUnusedByMemberId(memberId, now);
    sessionRepository.revokeAllActiveByMemberId(memberId, now);
  }

  @Transactional(
      noRollbackFor = {
        AuthException.class
      })
  public void reauthenticateForWithdrawal(
      Long memberId, String password, String googleCredential) {
    Member member =
        memberRepository
            .findById(memberId)
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.UNAUTHORIZED,
                        "AUTHENTICATION_REQUIRED",
                        "로그인이 필요합니다."));
    ensureAvailable(member);
    Instant now = clock.instant();
    if (credentialRepository.existsById(memberId)) {
      if (password == null || password.isBlank()) {
        throw new AuthException(
            HttpStatus.BAD_REQUEST,
            "PASSWORD_REQUIRED",
            "회원 탈퇴를 위해 현재 비밀번호를 입력해 주세요.");
      }
      reauthenticatePassword(member, password, now);
      return;
    }
    if (googleCredential == null || googleCredential.isBlank()) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "GOOGLE_REAUTHENTICATION_REQUIRED",
          "회원 탈퇴를 위해 Google 계정을 다시 확인해 주세요.");
    }
    GoogleIdentity google = googleIdTokenVerifier.verify(googleCredential);
    MemberOAuthIdentity identity =
        oauthIdentityRepository
            .findByMemberIdAndProvider(memberId, OAuthProvider.GOOGLE)
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.BAD_REQUEST,
                        "GOOGLE_REAUTHENTICATION_UNAVAILABLE",
                        "연결된 Google 계정을 확인할 수 없습니다."));
    if (!identity.getProviderSubject().equals(google.subject())) {
      throw new AuthException(
          HttpStatus.UNAUTHORIZED,
          "GOOGLE_REAUTHENTICATION_MISMATCH",
          "현재 계정에 연결된 Google 계정으로 다시 확인해 주세요.");
    }
  }

  @Transactional(readOnly = true)
  public Optional<AuthenticatedMember> authenticate(String rawToken) {
    if (rawToken == null || rawToken.isBlank()) {
      return Optional.empty();
    }
    Instant now = clock.instant();
    return sessionRepository
        .findWithMemberByTokenHash(tokenService.hash(rawToken))
        .filter(session -> session.getRevokedAt() == null)
        .filter(session -> session.getExpiresAt().isAfter(now))
        .map(MemberSession::getMember)
        .filter(member -> member.getStatus() == MemberStatus.ACTIVE)
        .filter(member -> member.getDeletedAt() == null)
        .map(
            member ->
                new AuthenticatedMember(
                    member.getId(),
                    member.getEmail(),
                    member.getNickname(),
                    member.getRole().name(),
                    isPasswordChangeRequired(member),
                    adminLevel(member)));
  }

  /** 관리자 권한 단계. 일반 회원은 추가 조회하지 않고 null이다. 프로필이 없는 관리자는 운영자로 본다. */
  public String adminLevel(Member member) {
    if (!member.isAdmin()) return null;
    return adminProfileRepository
        .findLevelByMemberId(member.getId())
        .map(Enum::name)
        .orElse("OPERATOR");
  }

  @Transactional
  public void logout(String rawToken) {
    if (rawToken == null || rawToken.isBlank()) {
      return;
    }
    sessionRepository
        .findWithMemberByTokenHash(tokenService.hash(rawToken))
        .filter(session -> session.getRevokedAt() == null)
        .ifPresent(
            session -> {
              session.revoke(clock.instant());
              sessionRepository.save(session);
            });
  }

  /** 변경 필요 표시는 발급한 관리자 계정에만 생기므로 일반 회원은 추가 조회하지 않는다. */
  private boolean isPasswordChangeRequired(Member member) {
    return member.isAdmin()
        && credentialRepository
            .findById(member.getId())
            .map(MemberCredential::isPasswordChangeRequired)
            .orElse(false);
  }

  private AuthResult issueSession(Member member, String browserLabel, Instant now) {
    return issueSession(member, browserLabel, now, false);
  }

  private AuthResult issueSession(
      Member member, String browserLabel, Instant now, boolean passwordChangeRequired) {
    String rawToken = tokenService.createToken();
    MemberSession session =
        new MemberSession(
            member,
            tokenService.hash(rawToken),
            normalizeBrowserLabel(browserLabel),
            now,
            now.plus(properties.sessionDuration()));
    sessionRepository.save(session);
    return new AuthResult(member, rawToken, passwordChangeRequired);
  }

  private String normalizeEmail(String email) {
    return email.trim().toLowerCase(Locale.ROOT);
  }

  private String normalizeBrowserLabel(String browserLabel) {
    if (browserLabel == null || browserLabel.isBlank()) {
      return null;
    }
    String trimmed = browserLabel.trim();
    return trimmed.substring(0, Math.min(trimmed.length(), 100));
  }

  private void validateGoogleSignup(
      String nickname, boolean termsAgreed, boolean privacyAgreed) {
    if (!termsAgreed || !privacyAgreed) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "REQUIRED_AGREEMENT_MISSING",
          "이용약관과 개인정보 수집·이용에 모두 동의해야 합니다.");
    }
    if (nickname.length() < 2 || nickname.length() > 30) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST, "INVALID_NICKNAME", "닉네임은 공백을 제외하고 2자 이상 30자 이하여야 합니다.");
    }
  }

  /**
   * 로그인·재인증할 수 있는 계정인지 확인한다. 정지된 일반 회원은 사유·기간과 이의 안내를 받고(ADR-0087), 기간이 이미 지났으면 바로 해제한다.
   * 탈퇴 회원과 이용 중지된 관리자 계정은 사유를 알리지 않는다.
   */
  private void ensureAvailable(Member member) {
    if (member.getStatus() == MemberStatus.SUSPENDED
        && !member.isAdmin()
        && member.getDeletedAt() == null) {
      if (sanctionService.releaseIfExpired(member, clock.instant())) {
        return;
      }
      throw suspended(member);
    }
    if (member.getStatus() != MemberStatus.ACTIVE || member.getDeletedAt() != null) {
      throw new AuthException(
          HttpStatus.FORBIDDEN, "ACCOUNT_UNAVAILABLE", "사용할 수 없는 계정입니다.");
    }
  }

  private static final DateTimeFormatter SUSPENDED_UNTIL_FORMAT =
      DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneId.of("Asia/Seoul"));

  /** 로그인 화면이 메시지를 그대로 보여 주므로 메시지에 사유·기간·이의 안내를 모두 담는다. */
  private static AuthException suspended(Member member) {
    String period =
        member.getSuspendedUntil() == null
            ? "영구"
            : SUSPENDED_UNTIL_FORMAT.format(member.getSuspendedUntil()) + "까지(한국 시간)";
    String message =
        "이용이 정지된 계정입니다. 사유: "
            + member.getSuspendReason()
            + " / 기간: "
            + period
            + ". 이의가 있으면 고객센터 FAQ의 안내를 확인해 주세요.";
    Map<String, String> details = new LinkedHashMap<>();
    details.put("reason", member.getSuspendReason());
    if (member.getSuspendedUntil() != null) {
      details.put("suspendedUntil", member.getSuspendedUntil().toString());
    }
    return new AuthException(HttpStatus.FORBIDDEN, "ACCOUNT_SUSPENDED", message, details);
  }

  private void reauthenticatePassword(Member member, String password, Instant now) {
    if (password.getBytes(StandardCharsets.UTF_8).length > 72) {
      passwordEncoder.matches("not-a-real-jobis-password", dummyPasswordHash);
      throw invalidCredentials();
    }
    MemberCredential credential =
        credentialRepository
            .findByMemberIdForUpdate(member.getId())
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.BAD_REQUEST,
                        "PASSWORD_REAUTHENTICATION_UNAVAILABLE",
                        "비밀번호가 없는 계정은 이 연결 방식을 사용할 수 없습니다."));
    if (credential.getLockedUntil() != null && credential.getLockedUntil().isAfter(now)) {
      throw new AuthException(
          HttpStatus.LOCKED, "ACCOUNT_TEMPORARILY_LOCKED", "로그인 실패가 반복되어 잠시 잠겼습니다.");
    }
    if (!passwordEncoder.matches(password, credential.getPasswordHash())) {
      credential.recordFailure(
          properties.loginMaxFailures(), now, now.plus(properties.loginLockDuration()));
      credentialRepository.save(credential);
      throw invalidCredentials();
    }
    credential.clearFailures(now);
    credentialRepository.save(credential);
  }

  private AuthException adminLoginRequired() {
    return new AuthException(
        HttpStatus.FORBIDDEN, "ADMIN_LOGIN_REQUIRED", "관리자 계정은 관리자 로그인을 이용해 주세요.");
  }

  private AuthException adminAccountRequired() {
    return new AuthException(
        HttpStatus.FORBIDDEN, "ADMIN_ACCOUNT_REQUIRED", "관리자 계정이 아닙니다.");
  }

  /** 로그인 실패를 접속 주소에 기록하고, 원인과 관계없이 같은 응답을 만든다 (ADR-0164). */
  private AuthException loginFailed(String remoteAddress) {
    loginRateLimiter.recordFailure(remoteAddress);
    long lockMinutes = Math.max(1, properties.loginLockDuration().toMinutes());
    return new AuthException(
        HttpStatus.UNAUTHORIZED,
        "INVALID_CREDENTIALS",
        "이메일 또는 비밀번호가 올바르지 않습니다. 여러 번 틀리면 "
            + lockMinutes
            + "분 동안 로그인이 제한됩니다.");
  }

  private AuthException invalidCredentials() {
    return new AuthException(
        HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "이메일 또는 비밀번호가 올바르지 않습니다.");
  }
}
