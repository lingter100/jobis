package com.jobis.api.admin.me;

import com.jobis.api.auth.domain.MemberSession;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/** 관리자 최근 로그인 기록. 세션은 로그아웃·만료 때 지우지 않고 폐기 시각만 남기므로 로그인 한 번이 한 행이다. */
public interface AdminLoginHistoryRepository extends Repository<MemberSession, Long> {

  @Query(
      "select new com.jobis.api.admin.me.AdminLoginRecord("
          + "s.createdAt, s.browserLabel, s.expiresAt, s.revokedAt) "
          + "from MemberSession s where s.member.id = :memberId "
          + "order by s.createdAt desc, s.id desc")
  List<AdminLoginRecord> findRecent(@Param("memberId") Long memberId, Pageable pageable);
}
