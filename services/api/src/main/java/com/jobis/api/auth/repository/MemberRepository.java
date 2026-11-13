package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberRole;
import com.jobis.api.auth.domain.MemberStatus;
import jakarta.persistence.LockModeType;
import java.util.Collection;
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

  /**
   * 아이디 찾기 후보. 일반 회원 중 탈퇴하지 않은 계정만 본다. 이름 비교는 서비스에서 한다 (ADR-0089).
   *
   * @param phoneNumberHashes 휴대폰 번호의 검색용 해시. 번호는 암호문이라 해시로 찾는다. 키 교체 중에는 두 개다 (ADR-0163)
   */
  @Query(
      "select m from Member m where m.phoneNumberHash in :phoneNumberHashes and m.role = :role "
          + "and m.status <> :withdrawn and m.deletedAt is null order by m.id asc")
  List<Member> findFindEmailCandidates(
      @Param("phoneNumberHashes") Collection<String> phoneNumberHashes,
      @Param("role") MemberRole role,
      @Param("withdrawn") MemberStatus withdrawn);

  boolean existsByNicknameIgnoreCaseAndIdNot(String nickname, Long id);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select member from Member member where member.id = :memberId")
  Optional<Member> findByIdForUpdate(@Param("memberId") Long memberId);
}
