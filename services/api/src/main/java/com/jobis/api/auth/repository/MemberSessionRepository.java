package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.MemberSession;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemberSessionRepository extends JpaRepository<MemberSession, Long> {

  @Query(
      "select session from MemberSession session join fetch session.member "
          + "where session.sessionTokenHash = :tokenHash")
  Optional<MemberSession> findWithMemberByTokenHash(@Param("tokenHash") String tokenHash);
}
