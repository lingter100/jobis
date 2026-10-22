package com.jobis.api.auth.service;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberCredential;
import com.jobis.api.auth.domain.MemberSession;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.auth.web.AuthenticatedMember;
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
  private final MemberSessionRepository sessionRepository;
  private final PasswordEncoder passwordEncoder;
  private final SessionTokenService tokenService;
  private final AuthProperties properties;
  private final Clock clock;
  private final String dummyPasswordHash;

  public AuthService(
      MemberRepository memberRepository,
      MemberCredentialRepository credentialRepository,
      MemberSessionRepository sessionRepository,
      PasswordEncoder passwordEncoder,
      SessionTokenService tokenService,
      AuthProperties properties,
      Clock clock) {
    this.memberRepository = memberRepository;
    this.credentialRepository = credentialRepository;
    this.sessionRepository = sessionRepository;
    this.passwordEncoder = passwordEncoder;
    this.tokenService = tokenService;
    this.properties = properties;
    this.clock = clock;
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

  private AuthException invalidCredentials() {
    return new AuthException(
        HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "이메일 또는 비밀번호가 올바르지 않습니다.");
  }
}
