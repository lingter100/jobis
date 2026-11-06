package com.jobis.api.admin.account;

import com.jobis.api.auth.domain.MemberStatus;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AdminProfileRepository extends JpaRepository<AdminProfile, Long> {

  @Query("select p.level from AdminProfile p where p.memberId = :memberId")
  Optional<AdminLevel> findLevelByMemberId(@Param("memberId") Long memberId);

  /**
   * 해지되지 않고 이용 중인 최고 관리자를 잠그고 가져온다. 동시에 강등·중지·해지해도 최고 관리자가 0명이 되지 않도록 검사 전에 부른다.
   */
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query(
      "select p from AdminProfile p join p.member m "
          + "where p.level = :level and p.revokedAt is null and m.status = :status")
  List<AdminProfile> lockActiveByLevel(
      @Param("level") AdminLevel level, @Param("status") MemberStatus status);
}
