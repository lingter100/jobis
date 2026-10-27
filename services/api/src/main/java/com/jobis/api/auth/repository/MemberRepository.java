package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberRole;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MemberRepository extends JpaRepository<Member, Long> {

  Optional<Member> findByEmailIgnoreCase(String email);

  boolean existsByEmailIgnoreCase(String email);

  boolean existsByNicknameIgnoreCase(String nickname);

  boolean existsByRole(MemberRole role);

  List<Member> findByRoleOrderByIdAsc(MemberRole role);
}
