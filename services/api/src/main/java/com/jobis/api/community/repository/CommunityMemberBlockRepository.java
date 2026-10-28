package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityMemberBlock;
import com.jobis.api.community.domain.CommunityMemberBlockId;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CommunityMemberBlockRepository
    extends JpaRepository<CommunityMemberBlock, CommunityMemberBlockId> {

  /** 차단 목록: [차단된 회원 ID, 닉네임, 차단 시각], 최근 차단순 */
  @Query(
      "select b.id.blockedId, m.nickname, b.createdAt"
          + " from CommunityMemberBlock b, Member m"
          + " where m.id = b.id.blockedId and b.id.blockerId = :blockerId"
          + " order by b.createdAt desc, b.id.blockedId desc")
  List<Object[]> findBlockedMembers(@Param("blockerId") Long blockerId);

  /** 삭제된 행 수를 돌려준다. 이미 해제된 상태여도 오류 없이 0이다. */
  @Modifying(flushAutomatically = true)
  @Query(
      "delete from CommunityMemberBlock b"
          + " where b.id.blockerId = :blockerId and b.id.blockedId = :blockedId")
  int deleteBlock(@Param("blockerId") Long blockerId, @Param("blockedId") Long blockedId);
}
