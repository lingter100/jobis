package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.Member;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemberRepository extends JpaRepository<Member, Long> {

  Optional<Member> findByEmailIgnoreCase(String email);

  boolean existsByEmailIgnoreCase(String email);

  boolean existsByNicknameIgnoreCase(String nickname);

  boolean existsByNicknameIgnoreCaseAndIdNot(String nickname, Long id);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select member from Member member where member.id = :memberId")
  Optional<Member> findByIdForUpdate(@Param("memberId") Long memberId);
}
