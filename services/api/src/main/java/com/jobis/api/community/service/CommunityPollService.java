package com.jobis.api.community.service;

import com.jobis.api.community.domain.CommunityPollOption;
import com.jobis.api.community.domain.CommunityPollVote;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.domain.PostMemberId;
import com.jobis.api.community.domain.PostType;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityPollOptionRepository;
import com.jobis.api.community.repository.CommunityPollVoteRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.service.CommunityViews.PollOptionView;
import com.jobis.api.community.service.CommunityViews.PollView;
import java.time.Clock;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 투표 참여·결과. 1인 1표이고 변경·취소는 없다. 결과는 투표한 사용자에게만 보여준다. */
@Service
public class CommunityPollService {

  private final CommunityPostRepository postRepository;
  private final CommunityPollOptionRepository optionRepository;
  private final CommunityPollVoteRepository voteRepository;
  private final Clock clock;

  public CommunityPollService(
      CommunityPostRepository postRepository,
      CommunityPollOptionRepository optionRepository,
      CommunityPollVoteRepository voteRepository,
      Clock clock) {
    this.postRepository = postRepository;
    this.optionRepository = optionRepository;
    this.voteRepository = voteRepository;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public PollView getPoll(Long postId, Long viewerId) {
    requireVisiblePoll(postId, viewerId);
    return view(postId, viewerId);
  }

  @Transactional
  public PollView vote(Long postId, Long memberId, Long optionId) {
    requireVisiblePoll(postId, memberId);
    if (voteRepository.existsById(new PostMemberId(postId, memberId))) {
      throw alreadyVoted();
    }
    boolean optionOfThisPoll =
        optionRepository.findByPostIdOrderBySortOrder(postId).stream()
            .anyMatch(option -> option.getId().equals(optionId));
    if (!optionOfThisPoll) {
      throw CommunityException.invalidField("optionId", "이 투표의 선택지가 아닙니다.");
    }
    try {
      voteRepository.saveAndFlush(
          new CommunityPollVote(postId, memberId, optionId, clock.instant()));
    } catch (DataIntegrityViolationException exception) {
      // 같은 회원의 동시 요청은 PK 중복으로 막힌다.
      throw alreadyVoted();
    }
    return view(postId, memberId);
  }

  /** 투표 글 상세 응답에도 쓴다. 투표하지 않았으면 득표 수를 비운다. */
  PollView view(Long postId, Long viewerId) {
    List<CommunityPollOption> options = optionRepository.findByPostIdOrderBySortOrder(postId);
    Long myOptionId =
        viewerId == null
            ? null
            : voteRepository
                .findById(new PostMemberId(postId, viewerId))
                .map(CommunityPollVote::getPollOptionId)
                .orElse(null);
    if (myOptionId == null) {
      return new PollView(
          options.stream()
              .map(option -> new PollOptionView(option.getId(), option.getLabel(), null))
              .toList(),
          null,
          null);
    }

    Map<Long, Long> counts = new HashMap<>();
    for (Object[] row : voteRepository.countByOption(postId)) {
      counts.put((Long) row[0], ((Number) row[1]).longValue());
    }
    long total = counts.values().stream().mapToLong(Long::longValue).sum();
    return new PollView(
        options.stream()
            .map(
                option ->
                    new PollOptionView(
                        option.getId(), option.getLabel(), counts.getOrDefault(option.getId(), 0L)))
            .toList(),
        myOptionId,
        total);
  }

  private void requireVisiblePoll(Long postId, Long viewerId) {
    CommunityPost post =
        postRepository
            .findVisibleToViewer(postId, viewerId)
            .orElseThrow(CommunityException::postNotFound);
    if (post.getType() != PostType.POLL) {
      throw new CommunityException(HttpStatus.BAD_REQUEST, "NOT_A_POLL", "투표 글이 아닙니다.");
    }
  }

  private static CommunityException alreadyVoted() {
    return new CommunityException(HttpStatus.CONFLICT, "ALREADY_VOTED", "이미 참여한 투표입니다.");
  }
}
