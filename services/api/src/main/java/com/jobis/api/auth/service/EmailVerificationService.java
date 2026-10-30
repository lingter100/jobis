package com.jobis.api.auth.service;

import com.jobis.api.auth.config.EmailVerificationProperties;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberEmailVerification;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.email.EmailVerificationSender;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberEmailVerificationRepository;
import com.jobis.api.auth.repository.MemberRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class EmailVerificationService {

  private final MemberRepository memberRepository;
  private final MemberEmailVerificationRepository verificationRepository;
  private final SessionTokenService tokenService;
  private final EmailVerificationSender sender;
  private final EmailVerificationProperties properties;
  private final Clock clock;
  private final TransactionTemplate transaction;

  public EmailVerificationService(
      MemberRepository memberRepository,
      MemberEmailVerificationRepository verificationRepository,
      SessionTokenService tokenService,
      EmailVerificationSender sender,
      EmailVerificationProperties properties,
      Clock clock,
      PlatformTransactionManager transactionManager) {
    this.memberRepository = memberRepository;
    this.verificationRepository = verificationRepository;
    this.tokenService = tokenService;
    this.sender = sender;
    this.properties = properties;
    this.clock = clock;
    this.transaction = new TransactionTemplate(transactionManager);
  }

  public RequestResult request(Long memberId) {
    if (!properties.enabled()) {
      throw new AuthException(
          HttpStatus.SERVICE_UNAVAILABLE,
          "EMAIL_DELIVERY_UNAVAILABLE",
          "인증 메일 발송이 아직 설정되지 않았습니다.");
    }
    PendingVerification pending = transaction.execute(status -> create(memberId));
    if (pending == null) throw unavailable();
    try {
      sender.send(pending.email(), pending.rawToken());
    } catch (RuntimeException exception) {
      transaction.executeWithoutResult(status -> consume(pending.tokenHash()));
      throw exception instanceof AuthException ? exception : unavailable();
    }
    return new RequestResult(pending.expiresAt(), pending.resendAvailableAt());
  }

  @Transactional
  public void confirm(String rawToken) {
    Instant now = clock.instant();
    MemberEmailVerification verification =
        verificationRepository
            .findByTokenHashForUpdate(tokenService.hash(rawToken))
            .orElseThrow(this::invalidToken);
    Member member = verification.getMember();
    if (verification.getConsumedAt() != null) {
      throw alreadyUsedToken();
    }
    if (!verification.getExpiresAt().isAfter(now)) {
      throw expiredToken();
    }
    if (member.getStatus() != MemberStatus.ACTIVE
        || member.getDeletedAt() != null
        || !verification.getEmailSnapshot().equalsIgnoreCase(member.getEmail())) {
      throw invalidToken();
    }
    verification.consume(now);
    member.markEmailVerified(now);
    verificationRepository.save(verification);
    memberRepository.save(member);
  }

  private PendingVerification create(Long memberId) {
    Instant now = clock.instant();
    Member member =
        memberRepository
            .findByIdForUpdate(memberId)
            .filter(found -> found.getStatus() == MemberStatus.ACTIVE)
            .filter(found -> found.getDeletedAt() == null)
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.UNAUTHORIZED,
                        "AUTHENTICATION_REQUIRED",
                        "로그인이 필요합니다."));
    if (member.isEmailVerified()) {
      throw new AuthException(
          HttpStatus.CONFLICT, "EMAIL_ALREADY_VERIFIED", "이미 인증된 이메일입니다.");
    }

    verificationRepository
        .findFirstByMemberIdOrderByCreatedAtDesc(memberId)
        .ifPresent(
            latest -> {
              if (latest.getCreatedAt().plus(properties.resendCooldown()).isAfter(now)) {
                throw new AuthException(
                    HttpStatus.TOO_MANY_REQUESTS,
                    "EMAIL_VERIFICATION_COOLDOWN",
                    "인증 메일은 잠시 후 다시 요청할 수 있습니다.");
              }
              if (latest.getConsumedAt() == null) latest.consume(now);
            });
    long recentRequests =
        verificationRepository.countByMemberIdAndCreatedAtAfter(memberId, now.minus(Duration.ofHours(1)));
    if (recentRequests >= properties.hourlyLimit()) {
      throw new AuthException(
          HttpStatus.TOO_MANY_REQUESTS,
          "EMAIL_VERIFICATION_RATE_LIMITED",
          "인증 메일 요청이 너무 많습니다. 한 시간 뒤 다시 시도해 주세요.");
    }

    String rawToken = tokenService.createToken();
    String tokenHash = tokenService.hash(rawToken);
    Instant expiresAt = now.plus(properties.tokenDuration());
    verificationRepository.saveAndFlush(
        new MemberEmailVerification(
            member, member.getEmail(), tokenHash, now, expiresAt));
    return new PendingVerification(
        member.getEmail(),
        rawToken,
        tokenHash,
        expiresAt,
        now.plus(properties.resendCooldown()));
  }

  private void consume(String tokenHash) {
    verificationRepository
        .findByTokenHashForUpdate(tokenHash)
        .filter(found -> found.getConsumedAt() == null)
        .ifPresent(
            found -> {
              found.consume(clock.instant());
              verificationRepository.save(found);
            });
  }

  private AuthException invalidToken() {
    return new AuthException(
        HttpStatus.BAD_REQUEST,
        "INVALID_EMAIL_VERIFICATION_TOKEN",
        "이메일 인증 링크가 올바르지 않습니다.");
  }

  private AuthException expiredToken() {
    return new AuthException(
        HttpStatus.GONE,
        "EMAIL_VERIFICATION_TOKEN_EXPIRED",
        "이메일 인증 링크가 만료되었습니다.");
  }

  private AuthException alreadyUsedToken() {
    return new AuthException(
        HttpStatus.CONFLICT,
        "EMAIL_VERIFICATION_TOKEN_ALREADY_USED",
        "이미 사용한 이메일 인증 링크입니다.");
  }

  private static AuthException unavailable() {
    return new AuthException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "EMAIL_DELIVERY_UNAVAILABLE",
        "인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }

  public record RequestResult(Instant expiresAt, Instant resendAvailableAt) {}

  private record PendingVerification(
      String email,
      String rawToken,
      String tokenHash,
      Instant expiresAt,
      Instant resendAvailableAt) {}
}
