package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.MemberPasswordReset;
import java.time.Instant;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemberPasswordResetRepository extends JpaRepository<MemberPasswordReset, Long> {

  @Query(
      "select reset from MemberPasswordReset reset join fetch reset.member "
          + "where reset.tokenHash = :tokenHash")
  Optional<MemberPasswordReset> findWithMemberByTokenHash(@Param("tokenHash") String tokenHash);

  @Modifying(flushAutomatically = true)
  @Query(
      "update MemberPasswordReset reset set reset.consumedAt = :now "
          + "where reset.member.id = :memberId and reset.consumedAt is null")
  int invalidateUnusedByMemberId(@Param("memberId") Long memberId, @Param("now") Instant now);

  @Modifying(flushAutomatically = true)
  @Query(
      "update MemberPasswordReset reset set reset.consumedAt = :now "
          + "where reset.tokenHash = :tokenHash and reset.consumedAt is null "
          + "and reset.expiresAt > :now")
  int consumeIfUsable(@Param("tokenHash") String tokenHash, @Param("now") Instant now);

  @Modifying(flushAutomatically = true)
  @Query(
      "update MemberPasswordReset reset set reset.consumedAt = :now "
          + "where reset.tokenHash = :tokenHash and reset.consumedAt is null")
  int invalidateByTokenHash(@Param("tokenHash") String tokenHash, @Param("now") Instant now);
}
