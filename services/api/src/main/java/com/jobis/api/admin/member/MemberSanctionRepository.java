package com.jobis.api.admin.member;

import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemberSanctionRepository extends JpaRepository<MemberSanction, Long> {

  /** 해제되지 않은 정지(경고 제외). 정상 상태에서는 회원당 많아야 한 건이다. */
  @Query(
      "select s from MemberSanction s where s.memberId = :memberId "
          + "and s.type <> com.jobis.api.admin.member.MemberSanctionType.WARNING "
          + "and s.releasedAt is null order by s.startedAt desc, s.id desc")
  List<MemberSanction> findActiveSuspensions(@Param("memberId") Long memberId);

  /** 종료 시각이 지났는데 아직 해제되지 않은 기간 정지. */
  @Query(
      "select s from MemberSanction s where s.releasedAt is null "
          + "and s.endsAt is not null and s.endsAt <= :now order by s.id")
  List<MemberSanction> findExpired(@Param("now") Instant now);

  @Query(
      "select s from MemberSanction s where s.memberId = :memberId "
          + "order by s.startedAt desc, s.id desc")
  List<MemberSanction> findHistory(@Param("memberId") Long memberId, Pageable pageable);
}
