package com.jobis.api.community.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.community.domain.CommunityComment;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityCommentRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.service.CommunityViews.CommentPage;
import com.jobis.api.community.service.CommunityViews.CommentView;
import java.time.Clock;
import java.time.Instant;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 댓글. 작성만 가능하고 수정·삭제는 없다(요구사항 5.14.1절). */
@Service
public class CommunityCommentService {

  static final int MAX_BODY_LENGTH = 1000;
  static final int MAX_PAGE_SIZE = 50;

  private final CommunityPostRepository postRepository;
  private final CommunityCommentRepository commentRepository;
  private final MemberRepository memberRepository;
  private final CommunityRateLimiter rateLimiter;
  private final CommunityCommentNotifier notifier;
  private final Clock clock;

  public CommunityCommentService(
      CommunityPostRepository postRepository,
      CommunityCommentRepository commentRepository,
      MemberRepository memberRepository,
      CommunityRateLimiter rateLimiter,
      CommunityCommentNotifier notifier,
      Clock clock) {
    this.postRepository = postRepository;
    this.commentRepository = commentRepository;
    this.memberRepository = memberRepository;
    this.rateLimiter = rateLimiter;
    this.notifier = notifier;
    this.clock = clock;
  }

  /** 조회자가 차단한 회원의 글이면 404, 차단한 회원의 댓글은 목록에서 뺀다. */
  @Transactional(readOnly = true)
  public CommentPage getComments(Long postId, Long viewerId, int page, int size) {
    postRepository
        .findVisibleToViewer(postId, viewerId)
        .orElseThrow(CommunityException::postNotFound);
    PageRequest pageable = PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, MAX_PAGE_SIZE));
    Slice<CommunityComment> slice =
        commentRepository.findVisibleByPostId(postId, viewerId, pageable);
    return new CommentPage(
        slice.getContent().stream().map(CommentView::of).toList(),
        slice.getNumber(),
        slice.getSize(),
        slice.hasNext());
  }

  @Transactional
  public CommentView create(Long postId, Long authorId, String rawBody) {
    CommunityPost post =
        postRepository
            .findVisibleToViewer(postId, authorId)
            .orElseThrow(CommunityException::postNotFound);
    String body = rawBody == null ? "" : rawBody.strip();
    if (body.isEmpty()) {
      throw CommunityException.invalidField("body", "댓글을 입력해 주세요.");
    }
    if (body.length() > MAX_BODY_LENGTH) {
      throw CommunityException.invalidField("body", "댓글은 1,000자 이하여야 합니다.");
    }

    Instant now = clock.instant();
    rateLimiter.checkComment(authorId, postId, body, now);
    Member author = memberRepository.findById(authorId).orElseThrow();
    CommunityComment comment =
        commentRepository.save(new CommunityComment(post, author, body, now));
    // 응답을 먼저 만든다. 집계 갱신 쿼리가 영속성 컨텍스트를 비우기 때문이다.
    CommentView view = CommentView.of(comment);
    // 집계 갱신이 영속성 컨텍스트를 비우기 전에 글쓴이 정보를 쓰는 알림을 먼저 남긴다 (S15P31B103-291).
    notifier.commented(post, authorId, now);
    postRepository.incrementCommentCount(postId);
    return view;
  }
}
