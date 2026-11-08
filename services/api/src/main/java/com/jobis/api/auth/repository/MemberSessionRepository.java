package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.MemberSession;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemberSessionRepository extends JpaRepository<MemberSession, Long> {

  @Query(
      "select session from MemberSession session join fetch session.member "
          + "where session.sessionTokenHash = :tokenHash")
  Optional<MemberSession> findWithMemberByTokenHash(@Param("tokenHash") String tokenHash);

  @Modifying(clearAutomatically = true, flushAutomatically = true)
  @Query(
      "update MemberSession session set session.revokedAt = :now, session.updatedAt = :now "
          + "where session.member.id = :memberId and session.revokedAt is null")
  int revokeAllActiveByMemberId(@Param("memberId") Long memberId, @Param("now") java.time.Instant now);

  /** 지금 쓰는 세션(keepTokenHash)만 남기고 같은 회원의 활성 세션을 모두 폐기한다. */
  @Modifying(clearAutomatically = true, flushAutomatically = true)
  @Query(
      "update MemberSession session set session.revokedAt = :now, session.updatedAt = :now "
          + "where session.member.id = :memberId and session.revokedAt is null "
          + "and session.sessionTokenHash <> :keepTokenHash")
  int revokeOtherActiveByMemberId(
      @Param("memberId") Long memberId,
      @Param("keepTokenHash") String keepTokenHash,
      @Param("now") java.time.Instant now);
}
