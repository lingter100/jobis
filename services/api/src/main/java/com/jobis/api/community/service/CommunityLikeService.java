package com.jobis.api.community.service;

import com.jobis.api.community.domain.CommunityPostLike;
import com.jobis.api.community.domain.PostMemberId;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityPostLikeRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.service.CommunityViews.LikeState;
import java.time.Clock;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 글 좋아요. 1인 1회이며 같은 요청을 반복해도 결과가 같다. like_count는 인기순 정렬 기준이다. */
@Service
public class CommunityLikeService {

  private final CommunityPostRepository postRepository;
  private final CommunityPostLikeRepository likeRepository;
  private final Clock clock;

  public CommunityLikeService(
      CommunityPostRepository postRepository,
      CommunityPostLikeRepository likeRepository,
      Clock clock) {
    this.postRepository = postRepository;
    this.likeRepository = likeRepository;
    this.clock = clock;
  }

  @Transactional
  public LikeState like(Long postId, Long memberId) {
    requireVisible(postId, memberId);
    if (!likeRepository.existsById(new PostMemberId(postId, memberId))) {
      try {
        likeRepository.saveAndFlush(new CommunityPostLike(postId, memberId, clock.instant()));
      } catch (DataIntegrityViolationException exception) {
        throw new CommunityException(
            HttpStatus.CONFLICT, "LIKE_CONFLICT", "잠시 후 다시 시도해 주세요.");
      }
      postRepository.addLikeCount(postId, 1);
    }
    return new LikeState(true, postRepository.findLikeCount(postId));
  }

  @Transactional
  public LikeState unlike(Long postId, Long memberId) {
    requireVisible(postId, memberId);
    if (likeRepository.deleteByPostAndMember(postId, memberId) > 0) {
      postRepository.addLikeCount(postId, -1);
    }
    return new LikeState(false, postRepository.findLikeCount(postId));
  }

  private void requireVisible(Long postId, Long viewerId) {
    postRepository
        .findVisibleToViewer(postId, viewerId)
        .orElseThrow(CommunityException::postNotFound);
  }
}
