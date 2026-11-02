package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.SignupEmailVerification;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SignupEmailVerificationRepository
    extends JpaRepository<SignupEmailVerification, Long> {

  Optional<SignupEmailVerification> findFirstByEmailOrderByCreatedAtDesc(String email);

  long countByEmailAndCreatedAtAfter(String email, Instant createdAfter);

  Optional<SignupEmailVerification> findByTokenHash(String tokenHash);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query(
      "select verification from SignupEmailVerification verification "
          + "where verification.tokenHash = :tokenHash")
  Optional<SignupEmailVerification> findByTokenHashForUpdate(
      @Param("tokenHash") String tokenHash);
}
