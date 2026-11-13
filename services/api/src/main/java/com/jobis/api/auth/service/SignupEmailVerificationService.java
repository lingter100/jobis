package com.jobis.api.auth.service;

import com.jobis.api.auth.config.EmailVerificationProperties;
import com.jobis.api.auth.domain.SignupEmailVerification;
import com.jobis.api.auth.email.EmailVerificationSender;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.SignupEmailVerificationRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class SignupEmailVerificationService {

  private final MemberRepository memberRepository;
  private final SignupEmailVerificationRepository verificationRepository;
  private final SignupEmailVerificationRateLimiter rateLimiter;
  private final SessionTokenService tokenService;
  private final EmailVerificationSender sender;
  private final EmailVerificationProperties properties;
  private final Clock clock;
  private final TransactionTemplate transaction;

  public SignupEmailVerificationService(
      MemberRepository memberRepository,
      SignupEmailVerificationRepository verificationRepository,
      SignupEmailVerificationRateLimiter rateLimiter,
      SessionTokenService tokenService,
      EmailVerificationSender sender,
      EmailVerificationProperties properties,
      Clock clock,
      PlatformTransactionManager transactionManager) {
    this.memberRepository = memberRepository;
    this.verificationRepository = verificationRepository;
    this.rateLimiter = rateLimiter;
    this.tokenService = tokenService;
    this.sender = sender;
    this.properties = properties;
    this.clock = clock;
    this.transaction = new TransactionTemplate(transactionManager);
  }

  public RequestResult request(String requestedEmail, String remoteAddress) {
    // 가입 전 인증이 필수가 아니면 메일을 보내지 않는다. 가입 API도 이때는 인증 토큰을 보지 않으므로, 화면이 메일을
    // 기다리지 않고 바로 가입 정보를 받게 알려 준다. 이메일을 조회하지 않아 가입 여부는 드러나지 않는다.
    if (!properties.signupRequired()) return RequestResult.notRequired();
    if (!properties.enabled()) throw unavailable();
    String email = normalizeEmail(requestedEmail);
    rateLimiter.check(email, remoteAddress);
    // 가입된 이메일도 같은 기록·같은 요청 제한·같은 응답을 거친다. 누구나 부를 수 있는 요청이라 응답이 다르면
    // 가입 여부를 알려 주게 된다 (ADR-0164).
    boolean registered = memberRepository.existsByEmailIgnoreCase(email);

    PendingVerification pending = transaction.execute(status -> create(email));
    if (pending == null) throw unavailable();
    try {
      if (registered) {
        sender.sendAlreadyRegistered(pending.email());
      } else {
        sender.sendSignup(pending.email(), pending.rawToken());
      }
    } catch (RuntimeException exception) {
      // 보내지 못한 요청은 이메일 기준 재요청 대기·시간당 횟수에서 뺀다. 서버의 발송 장애로 사용자가 막히지 않고,
      // 오류가 요청 제한(429)으로 바뀌어 원인이 가려지지 않게 한다. 접속 주소 기준 횟수는 그대로 두어, 장애 중
      // 반복 요청이 메일 서버 연결을 계속 만들지 못하게 한다. 가입된 이메일도 같은 경로라 응답은 여전히 같다.
      transaction.executeWithoutResult(status -> discard(pending.tokenHash()));
      rateLimiter.releaseEmailAttempt(email);
      throw exception instanceof AuthException ? exception : unavailable();
    }
    if (registered) {
      // 보내지 않은 인증 토큰은 쓸 일이 없으므로 바로 무효화한다.
      transaction.executeWithoutResult(status -> consume(pending.tokenHash()));
    }
    return new RequestResult(true, pending.expiresAt(), pending.resendAvailableAt());
  }

  @Transactional(readOnly = true)
  public String confirm(String rawToken) {
    SignupEmailVerification verification =
        verificationRepository
            .findByTokenHash(tokenService.hash(rawToken))
            .orElseThrow(this::invalidToken);
    validateUsable(verification, clock.instant());
    return verification.getEmail();
  }

  @Transactional
  public boolean verifyForSignup(String normalizedEmail, String rawToken, Instant now) {
    if (!properties.signupRequired()) return false;
    if (rawToken == null || rawToken.isBlank()) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "EMAIL_VERIFICATION_REQUIRED",
          "이메일 인증을 완료한 뒤 회원가입해 주세요.");
    }
    SignupEmailVerification verification =
        verificationRepository
            .findByTokenHashForUpdate(tokenService.hash(rawToken))
            .orElseThrow(this::invalidToken);
    validateUsable(verification, now);
    if (!verification.getEmail().equalsIgnoreCase(normalizedEmail)) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "SIGNUP_EMAIL_VERIFICATION_EMAIL_MISMATCH",
          "인증한 이메일과 회원가입 이메일이 일치하지 않습니다.");
    }
    verification.consume(now);
    verificationRepository.save(verification);
    return true;
  }

  private PendingVerification create(String email) {
    Instant now = clock.instant();
    verificationRepository
        .findFirstByEmailOrderByCreatedAtDesc(email)
        .ifPresent(
            latest -> {
              if (latest.getCreatedAt().plus(properties.resendCooldown()).isAfter(now)) {
                throw new AuthException(
                    HttpStatus.TOO_MANY_REQUESTS,
                    "SIGNUP_EMAIL_VERIFICATION_COOLDOWN",
                    "인증 메일은 잠시 뒤 다시 요청할 수 있습니다.");
              }
              if (latest.getConsumedAt() == null) latest.consume(now);
            });
    long recentRequests =
        verificationRepository.countByEmailAndCreatedAtAfter(
            email, now.minus(Duration.ofHours(1)));
    if (recentRequests >= properties.hourlyLimit()) {
      throw new AuthException(
          HttpStatus.TOO_MANY_REQUESTS,
          "SIGNUP_EMAIL_VERIFICATION_RATE_LIMITED",
          "회원가입 이메일 인증 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
    }

    String rawToken = tokenService.createToken();
    String tokenHash = tokenService.hash(rawToken);
    Instant expiresAt = now.plus(properties.tokenDuration());
    verificationRepository.saveAndFlush(
        new SignupEmailVerification(email, tokenHash, now, expiresAt));
    return new PendingVerification(
        email,
        rawToken,
        tokenHash,
        expiresAt,
        now.plus(properties.resendCooldown()));
  }

  private void validateUsable(SignupEmailVerification verification, Instant now) {
    if (verification.getConsumedAt() != null) throw alreadyUsedToken();
    if (!verification.getExpiresAt().isAfter(now)) throw expiredToken();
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

  /** 메일로 나가지 않은 토큰은 쓸 수 없으므로 기록째 지운다. 남겨 두면 재요청 대기와 시간당 횟수에 잡힌다. */
  private void discard(String tokenHash) {
    verificationRepository.findByTokenHash(tokenHash).ifPresent(verificationRepository::delete);
  }

  private static String normalizeEmail(String email) {
    return email.trim().toLowerCase(Locale.ROOT);
  }

  private AuthException invalidToken() {
    return new AuthException(
        HttpStatus.BAD_REQUEST,
        "INVALID_SIGNUP_EMAIL_VERIFICATION_TOKEN",
        "회원가입 이메일 인증 링크가 올바르지 않습니다.");
  }

  private AuthException expiredToken() {
    return new AuthException(
        HttpStatus.GONE,
        "SIGNUP_EMAIL_VERIFICATION_TOKEN_EXPIRED",
        "회원가입 이메일 인증 링크가 만료되었습니다.");
  }

  private AuthException alreadyUsedToken() {
    return new AuthException(
        HttpStatus.CONFLICT,
        "SIGNUP_EMAIL_VERIFICATION_TOKEN_ALREADY_USED",
        "이미 사용했거나 새 요청으로 무효화된 회원가입 이메일 인증 링크입니다.");
  }

  private static AuthException unavailable() {
    return new AuthException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "EMAIL_DELIVERY_UNAVAILABLE",
        "인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }

  public record RequestResult(
      boolean verificationRequired, Instant expiresAt, Instant resendAvailableAt) {

    static RequestResult notRequired() {
      return new RequestResult(false, null, null);
    }
  }

  private record PendingVerification(
      String email,
      String rawToken,
      String tokenHash,
      Instant expiresAt,
      Instant resendAvailableAt) {}
}
