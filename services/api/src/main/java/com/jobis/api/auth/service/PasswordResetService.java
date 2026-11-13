package com.jobis.api.auth.service;

import com.jobis.api.auth.config.PasswordResetProperties;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberCredential;
import com.jobis.api.auth.domain.MemberPasswordReset;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.email.PasswordResetSender;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberPasswordResetRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class PasswordResetService {

  private static final Logger log = LoggerFactory.getLogger(PasswordResetService.class);

  private final MemberRepository memberRepository;
  private final MemberCredentialRepository credentialRepository;
  private final MemberPasswordResetRepository resetRepository;
  private final MemberSessionRepository sessionRepository;
  private final PasswordResetRateLimiter rateLimiter;
  private final PasswordResetSender sender;
  private final SessionTokenService tokenService;
  private final PasswordEncoder passwordEncoder;
  private final PasswordResetProperties properties;
  private final Clock clock;
  private final TransactionTemplate transaction;

  public PasswordResetService(
      MemberRepository memberRepository,
      MemberCredentialRepository credentialRepository,
      MemberPasswordResetRepository resetRepository,
      MemberSessionRepository sessionRepository,
      PasswordResetRateLimiter rateLimiter,
      PasswordResetSender sender,
      SessionTokenService tokenService,
      PasswordEncoder passwordEncoder,
      PasswordResetProperties properties,
      Clock clock,
      PlatformTransactionManager transactionManager) {
    this.memberRepository = memberRepository;
    this.credentialRepository = credentialRepository;
    this.resetRepository = resetRepository;
    this.sessionRepository = sessionRepository;
    this.rateLimiter = rateLimiter;
    this.sender = sender;
    this.tokenService = tokenService;
    this.passwordEncoder = passwordEncoder;
    this.properties = properties;
    this.clock = clock;
    this.transaction = new TransactionTemplate(transactionManager);
  }

  public void request(String requestedEmail, String remoteAddress) {
    // 메일을 보낼 수 없는 설정이면 계정을 찾기 전에 모든 요청을 같은 503으로 거절한다. 누구에게나 같은 응답이라 계정
    // 존재가 드러나지 않고, 오지 않을 메일을 기다리게 하지 않는다. 발송 중 실패는 아래에서 계속 202로 응답한다.
    if (!properties.enabled() || !sender.available()) throw unavailable();
    String email = normalizeEmail(requestedEmail);
    rateLimiter.check(email, remoteAddress);

    PendingReset pending = transaction.execute(status -> create(email));
    if (pending == null) return;
    try {
      sender.send(pending.email(), pending.rawToken());
    } catch (RuntimeException exception) {
      transaction.executeWithoutResult(
          status -> resetRepository.invalidateByTokenHash(pending.tokenHash(), clock.instant()));
      log.warn("비밀번호 재설정 메일 발송에 실패해 발급 토큰을 무효화했습니다.");
    }
  }

  @Transactional
  public void complete(String rawToken, String newPassword) {
    Instant now = clock.instant();
    String tokenHash = tokenService.hash(rawToken);
    MemberPasswordReset reset =
        resetRepository.findWithMemberByTokenHash(tokenHash).orElseThrow(this::invalidToken);
    if (reset.getConsumedAt() != null) throw alreadyUsedToken();
    if (!reset.getExpiresAt().isAfter(now)) throw expiredToken();

    Member member = reset.getMember();
    if (member.getStatus() != MemberStatus.ACTIVE || member.getDeletedAt() != null) {
      throw invalidToken();
    }
    PasswordPolicy.validate(newPassword);
    MemberCredential credential =
        credentialRepository
            .findByMemberIdForUpdate(member.getId())
            .orElseThrow(this::invalidToken);
    if (passwordEncoder.matches(newPassword, credential.getPasswordHash())) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "PASSWORD_UNCHANGED",
          "새 비밀번호는 현재 비밀번호와 다르게 입력해 주세요.");
    }

    if (resetRepository.consumeIfUsable(tokenHash, now) != 1) {
      throw alreadyUsedToken();
    }
    credential.changePassword(passwordEncoder.encode(newPassword), now);
    credentialRepository.save(credential);
    sessionRepository.revokeAllActiveByMemberId(member.getId(), now);
  }

  private PendingReset create(String email) {
    Optional<Member> found = memberRepository.findByEmailIgnoreCase(email);
    if (found.isEmpty()) return null;
    Member member = memberRepository.findByIdForUpdate(found.get().getId()).orElse(null);
    if (member == null
        || member.getStatus() != MemberStatus.ACTIVE
        || member.getDeletedAt() != null
        || !credentialRepository.existsById(member.getId())) {
      return null;
    }

    Instant now = clock.instant();
    resetRepository.invalidateUnusedByMemberId(member.getId(), now);
    String rawToken = tokenService.createToken();
    String tokenHash = tokenService.hash(rawToken);
    resetRepository.saveAndFlush(
        new MemberPasswordReset(member, tokenHash, now, now.plus(properties.tokenDuration())));
    return new PendingReset(member.getEmail(), rawToken, tokenHash);
  }

  private static String normalizeEmail(String email) {
    return email.trim().toLowerCase(Locale.ROOT);
  }

  private static AuthException unavailable() {
    return new AuthException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "EMAIL_DELIVERY_UNAVAILABLE",
        "비밀번호 재설정 메일을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }

  private AuthException invalidToken() {
    return new AuthException(
        HttpStatus.BAD_REQUEST,
        "INVALID_PASSWORD_RESET_TOKEN",
        "비밀번호 재설정 링크가 올바르지 않습니다.");
  }

  private AuthException expiredToken() {
    return new AuthException(
        HttpStatus.GONE,
        "PASSWORD_RESET_TOKEN_EXPIRED",
        "비밀번호 재설정 링크가 만료되었습니다.");
  }

  private AuthException alreadyUsedToken() {
    return new AuthException(
        HttpStatus.CONFLICT,
        "PASSWORD_RESET_TOKEN_ALREADY_USED",
        "이미 사용했거나 새 요청으로 무효화된 비밀번호 재설정 링크입니다.");
  }

  private record PendingReset(String email, String rawToken, String tokenHash) {}
}
