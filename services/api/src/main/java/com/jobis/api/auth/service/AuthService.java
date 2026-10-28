package com.jobis.api.auth.service;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberCredential;
import com.jobis.api.auth.domain.MemberOAuthIdentity;
import com.jobis.api.auth.domain.MemberSession;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.domain.OAuthProvider;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.google.GoogleIdTokenVerifier;
import com.jobis.api.auth.google.GoogleIdentity;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.auth.web.GoogleAuthRequest;
import com.jobis.api.auth.web.LoginRequest;
import com.jobis.api.auth.web.SignupRequest;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Locale;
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
  private final PasswordEncoder passwordEncoder;
  private final SessionTokenService tokenService;
  private final AuthProperties properties;
  private final Clock clock;
  private final GoogleIdTokenVerifier googleIdTokenVerifier;
  private final String dummyPasswordHash;

  public AuthService(
      MemberRepository memberRepository,
      MemberCredentialRepository credentialRepository,
      MemberOAuthIdentityRepository oauthIdentityRepository,
      MemberSessionRepository sessionRepository,
      PasswordEncoder passwordEncoder,
      SessionTokenService tokenService,
      AuthProperties properties,
      Clock clock,
      GoogleIdTokenVerifier googleIdTokenVerifier) {
    this.memberRepository = memberRepository;
    this.credentialRepository = credentialRepository;
    this.oauthIdentityRepository = oauthIdentityRepository;
    this.sessionRepository = sessionRepository;
    this.passwordEncoder = passwordEncoder;
    this.tokenService = tokenService;
    this.properties = properties;
    this.clock = clock;
    this.googleIdTokenVerifier = googleIdTokenVerifier;
    this.dummyPasswordHash = passwordEncoder.encode("not-a-real-jobis-password");
  }

  @Transactional
  public AuthResult signup(SignupRequest request, String browserLabel) {
    String email = normalizeEmail(request.email());
    String nickname = request.nickname().trim();
    validatePassword(request.password());
    if (nickname.length() < 2 || nickname.length() > 30) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST, "INVALID_NICKNAME", "닉네임은 공백을 제외하고 2자 이상 30자 이하여야 합니다.");
    }

    if (memberRepository.existsByEmailIgnoreCase(email)) {
      throw new AuthException(HttpStatus.CONFLICT, "EMAIL_ALREADY_EXISTS", "이미 가입된 이메일입니다.");
    }
    if (memberRepository.existsByNicknameIgnoreCase(nickname)) {
      throw new AuthException(HttpStatus.CONFLICT, "NICKNAME_ALREADY_EXISTS", "이미 사용 중인 닉네임입니다.");
    }

    Instant now = clock.instant();
    Member member = memberRepository.save(new Member(email, nickname, now));
    credentialRepository.save(
        new MemberCredential(member, passwordEncoder.encode(request.password()), now));
    return issueSession(member, browserLabel, now);
  }

  @Transactional(
      noRollbackFor = {
        AuthException.class
      })
  public AuthResult login(LoginRequest request, String browserLabel) {
    String email = normalizeEmail(request.email());
    if (request.password().getBytes(StandardCharsets.UTF_8).length > 72) {
      passwordEncoder.matches("not-a-real-jobis-password", dummyPasswordHash);
      throw invalidCredentials();
    }
    Optional<Member> foundMember = memberRepository.findByEmailIgnoreCase(email);
    if (foundMember.isEmpty()) {
      passwordEncoder.matches(request.password(), dummyPasswordHash);
      throw invalidCredentials();
    }

    Member member = foundMember.get();
    MemberCredential credential =
        credentialRepository
            .findByMemberIdForUpdate(member.getId())
            .orElseThrow(this::invalidCredentials);
    Instant now = clock.instant();

    if (credential.getLockedUntil() != null && credential.getLockedUntil().isAfter(now)) {
      throw new AuthException(
          HttpStatus.LOCKED, "ACCOUNT_TEMPORARILY_LOCKED", "로그인 실패가 반복되어 잠시 잠겼습니다.");
    }

    if (!passwordEncoder.matches(request.password(), credential.getPasswordHash())) {
      credential.recordFailure(
          properties.loginMaxFailures(), now, now.plus(properties.loginLockDuration()));
      credentialRepository.save(credential);
      throw invalidCredentials();
    }

    if (member.getStatus() != MemberStatus.ACTIVE || member.getDeletedAt() != null) {
      throw new AuthException(
          HttpStatus.FORBIDDEN, "ACCOUNT_UNAVAILABLE", "사용할 수 없는 계정입니다.");
    }

    credential.clearFailures(now);
    credentialRepository.save(credential);
    return issueSession(member, browserLabel, now);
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
    if (memberRepository.existsByNicknameIgnoreCase(nickname)) {
      throw new AuthException(
          HttpStatus.CONFLICT, "NICKNAME_ALREADY_EXISTS", "이미 사용 중인 닉네임입니다.");
    }

    Member member = new Member(googleEmail, nickname, now);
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
    validatePassword(newPassword);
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
                    member.getRole().name()));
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

  private AuthResult issueSession(Member member, String browserLabel, Instant now) {
    String rawToken = tokenService.createToken();
    MemberSession session =
        new MemberSession(
            member,
            tokenService.hash(rawToken),
            normalizeBrowserLabel(browserLabel),
            now,
            now.plus(properties.sessionDuration()));
    sessionRepository.save(session);
    return new AuthResult(member, rawToken);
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

  private void validatePassword(String password) {
    boolean hasLetter =
        password
            .chars()
            .anyMatch(
                value ->
                    (value >= 'A' && value <= 'Z') || (value >= 'a' && value <= 'z'));
    boolean hasDigit = password.chars().anyMatch(Character::isDigit);
    boolean hasSpecial = password.chars().anyMatch(value -> !Character.isLetterOrDigit(value));
    int utf8Bytes = password.getBytes(StandardCharsets.UTF_8).length;
    if (password.length() < 8
        || password.length() > 64
        || utf8Bytes > 72
        || !hasLetter
        || !hasDigit
        || !hasSpecial
        || password.chars().anyMatch(Character::isWhitespace)) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "WEAK_PASSWORD",
          "비밀번호는 공백 없이 8~64자이며 영문·숫자·특수문자를 포함해야 합니다.");
    }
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

  private void ensureAvailable(Member member) {
    if (member.getStatus() != MemberStatus.ACTIVE || member.getDeletedAt() != null) {
      throw new AuthException(
          HttpStatus.FORBIDDEN, "ACCOUNT_UNAVAILABLE", "사용할 수 없는 계정입니다.");
    }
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

  private AuthException invalidCredentials() {
    return new AuthException(
        HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "이메일 또는 비밀번호가 올바르지 않습니다.");
  }
}
