package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.MemberEmailVerification;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemberEmailVerificationRepository
    extends JpaRepository<MemberEmailVerification, Long> {

  Optional<MemberEmailVerification> findFirstByMemberIdOrderByCreatedAtDesc(Long memberId);

  long countByMemberIdAndCreatedAtAfter(Long memberId, Instant createdAfter);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query(
      "select verification from MemberEmailVerification verification join fetch verification.member "
          + "where verification.tokenHash = :tokenHash")
  Optional<MemberEmailVerification> findByTokenHashForUpdate(
      @Param("tokenHash") String tokenHash);
}
