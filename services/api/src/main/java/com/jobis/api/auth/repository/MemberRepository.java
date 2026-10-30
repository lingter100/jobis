package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberRole;
import com.jobis.api.auth.domain.MemberStatus;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemberRepository extends JpaRepository<Member, Long> {

  Optional<Member> findByEmailIgnoreCase(String email);

  boolean existsByEmailIgnoreCase(String email);

  boolean existsByNicknameIgnoreCase(String nickname);

  boolean existsByRole(MemberRole role);

  List<Member> findByRoleOrderByIdAsc(MemberRole role);

  /** 관리자 회원 목록. 검색어는 이메일·닉네임 일부(소문자로 넘긴다), 상태는 비우면 거르지 않는다. */
  @Query(
      "select m from Member m where m.role = :role "
          + "and (:status is null or m.status = :status) "
          + "and (:query is null or lower(m.email) like :query or lower(m.nickname) like :query) "
          + "order by m.id desc")
  Slice<Member> searchForAdmin(
      @Param("role") MemberRole role,
      @Param("status") MemberStatus status,
      @Param("query") String query,
      Pageable pageable);

  boolean existsByNicknameIgnoreCaseAndIdNot(String nickname, Long id);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select member from Member member where member.id = :memberId")
  Optional<Member> findByIdForUpdate(@Param("memberId") Long memberId);
}
