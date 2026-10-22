package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.MemberCredential;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemberCredentialRepository extends JpaRepository<MemberCredential, Long> {

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select credential from MemberCredential credential where credential.memberId = :memberId")
  Optional<MemberCredential> findByMemberIdForUpdate(@Param("memberId") Long memberId);
}
