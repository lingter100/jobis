package com.jobis.api.community.service;

import com.jobis.api.community.domain.CommunityComment;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.repository.CommunityCommentRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.service.CommunityViews.FeedPage;
import com.jobis.api.community.service.CommunityViews.MyComment;
import com.jobis.api.community.service.CommunityViews.MyCommentPage;
import com.jobis.api.community.service.CommunityViews.PostSummary;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 내 활동: 내 댓글과 내가 좋아요한 글 (S15P31B103-288). 내 글은 사용자별 작성 글 API를 쓴다. 원글이 관리자 숨김·작성자 삭제이거나 내가 차단한
 * 회원의 글이면 피드처럼 빼서, 눌렀을 때 없는 글이 나오는 항목을 남기지 않는다. 로그인 필요.
 */
@Service
@Transactional(readOnly = true)
public class CommunityActivityService {

  static final int MAX_PAGE_SIZE = 50;

  private final CommunityCommentRepository commentRepository;
  private final CommunityPostRepository postRepository;

  public CommunityActivityService(
      CommunityCommentRepository commentRepository, CommunityPostRepository postRepository) {
    this.commentRepository = commentRepository;
    this.postRepository = postRepository;
  }

  /** 내 댓글, 최신순. 관리자가 숨긴 댓글은 뺀다. */
  public MyCommentPage myComments(Long memberId, int page, int size) {
    Slice<CommunityComment> slice = commentRepository.findMine(memberId, pageable(page, size));
    return new MyCommentPage(
        slice.getContent().stream().map(MyComment::of).toList(),
        slice.getNumber(),
        slice.getSize(),
        slice.hasNext());
  }

  /** 좋아요한 글, 좋아요를 누른 순(최신 먼저). 피드와 같은 항목이고 likedByMe는 항상 true다. */
  public FeedPage likedPosts(Long memberId, int page, int size) {
    Slice<CommunityPost> slice = postRepository.findLikedBy(memberId, pageable(page, size));
    return new FeedPage(
        slice.getContent().stream().map(post -> PostSummary.of(post, true)).toList(),
        slice.getNumber(),
        slice.getSize(),
        slice.hasNext(),
        false);
  }

  private static Pageable pageable(int page, int size) {
    return PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, MAX_PAGE_SIZE));
  }
}
