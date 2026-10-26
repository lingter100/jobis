package com.jobis.api.community.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.community.domain.CommunityMemberBlock;
import com.jobis.api.community.domain.CommunityMemberBlockId;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityMemberBlockRepository;
import com.jobis.api.community.service.CommunityViews.BlockList;
import com.jobis.api.community.service.CommunityViews.BlockedMember;
import java.time.Clock;
import java.time.Instant;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 단방향 차단. 차단한 회원에게만 상대의 글·댓글을 숨긴다(요구사항 5.14.1절). */
@Service
public class CommunityBlockService {

  private final CommunityMemberBlockRepository blockRepository;
  private final MemberRepository memberRepository;
  private final Clock clock;

  public CommunityBlockService(
      CommunityMemberBlockRepository blockRepository,
      MemberRepository memberRepository,
      Clock clock) {
    this.blockRepository = blockRepository;
    this.memberRepository = memberRepository;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public BlockList getBlocks(Long blockerId) {
    return new BlockList(
        blockRepository.findBlockedMembers(blockerId).stream()
            .map(row -> new BlockedMember((Long) row[0], (String) row[1], (Instant) row[2]))
            .toList());
  }

  /** 이미 차단했으면 기존 차단을 그대로 돌려준다. */
  @Transactional
  public BlockedMember block(Long blockerId, Long blockedId) {
    if (blockerId.equals(blockedId)) {
      throw new CommunityException(
          HttpStatus.BAD_REQUEST, "CANNOT_BLOCK_SELF", "자기 자신은 차단할 수 없습니다.");
    }
    Member blocked =
        memberRepository
            .findById(blockedId)
            .filter(member -> member.getDeletedAt() == null)
            .orElseThrow(CommunityException::memberNotFound);

    CommunityMemberBlockId id = new CommunityMemberBlockId(blockerId, blockedId);
    CommunityMemberBlock block = blockRepository.findById(id).orElse(null);
    if (block == null) {
      try {
        block =
            blockRepository.saveAndFlush(
                new CommunityMemberBlock(blockerId, blockedId, clock.instant()));
      } catch (DataIntegrityViolationException exception) {
        throw new CommunityException(
            HttpStatus.CONFLICT, "BLOCK_CONFLICT", "잠시 후 다시 시도해 주세요.");
      }
    }
    return new BlockedMember(blocked.getId(), blocked.getNickname(), block.getCreatedAt());
  }

  /** 이미 해제된 상태여도 오류 없이 끝난다. */
  @Transactional
  public void unblock(Long blockerId, Long blockedId) {
    blockRepository.deleteBlock(blockerId, blockedId);
  }
}
