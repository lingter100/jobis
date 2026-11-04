package com.jobis.api.community.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.community.domain.CommunityMemberBlockId;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityMemberBlockRepository;
import com.jobis.api.community.repository.CommunityPostLikeRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.repository.CommunityTopicRepository;
import com.jobis.api.community.service.CommunityViews.Author;
import com.jobis.api.community.service.CommunityViews.FeedPage;
import com.jobis.api.community.service.CommunityViews.MemberPosts;
import com.jobis.api.community.service.CommunityViews.PopularPost;
import com.jobis.api.community.service.CommunityViews.PopularPosts;
import com.jobis.api.community.service.CommunityViews.PostSummary;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.data.domain.Limit;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class CommunityFeedService {

  /** 비로그인 사용자는 화면에서 가리는 것과 별개로 서버 응답 자체를 4개로 제한한다. */
  static final int GUEST_PREVIEW_SIZE = 4;

  static final int MAX_PAGE_SIZE = 50;
  static final int POPULAR_SIZE = 10;
  static final Duration POPULAR_WINDOW = Duration.ofHours(48);

  private final CommunityPostRepository postRepository;
  private final CommunityPostLikeRepository likeRepository;
  private final CommunityMemberBlockRepository blockRepository;
  private final MemberRepository memberRepository;
  private final CommunityTopicRepository topicRepository;
  private final Clock clock;

  public CommunityFeedService(
      CommunityPostRepository postRepository,
      CommunityPostLikeRepository likeRepository,
      CommunityMemberBlockRepository blockRepository,
      MemberRepository memberRepository,
      CommunityTopicRepository topicRepository,
      Clock clock) {
    this.postRepository = postRepository;
    this.likeRepository = likeRepository;
    this.blockRepository = blockRepository;
    this.memberRepository = memberRepository;
    this.topicRepository = topicRepository;
    this.clock = clock;
  }

  public FeedPage getFeed(Long viewerId, CommunityPostSort sort, int page, int size) {
    boolean limited = viewerId == null;
    Pageable pageable =
        limited
            ? PageRequest.of(0, GUEST_PREVIEW_SIZE, sort.toSort())
            : PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, MAX_PAGE_SIZE), sort.toSort());
    Slice<CommunityPost> slice = postRepository.findFeed(viewerId, pageable);
    Set<Long> liked = likedPostIds(viewerId, slice.getContent());
    return new FeedPage(
        slice.getContent().stream()
            .map(post -> PostSummary.of(post, liked.contains(post.getId())))
            .toList(),
        slice.getNumber(),
        slice.getSize(),
        !limited && slice.hasNext(),
        limited);
  }

  /** 사용자별 작성 글(최신순). 없는·탈퇴한 회원은 404, 조회자가 차단한 회원이면 목록을 비우고 blocked로 알린다. */
  public MemberPosts getMemberPosts(Long viewerId, Long memberId, int page, int size) {
    Member member =
        memberRepository
            .findById(memberId)
            .filter(found -> found.getDeletedAt() == null)
            .orElseThrow(CommunityException::memberNotFound);
    Author author = Author.of(member);
    int pageSize = Math.clamp(size, 1, MAX_PAGE_SIZE);
    if (blockRepository.existsById(new CommunityMemberBlockId(viewerId, memberId))) {
      return new MemberPosts(author, List.of(), 0, pageSize, false, true);
    }

    Slice<CommunityPost> slice =
        postRepository.findByAuthor(memberId, PageRequest.of(Math.max(page, 0), pageSize));
    Set<Long> liked = likedPostIds(viewerId, slice.getContent());
    return new MemberPosts(
        author,
        slice.getContent().stream()
            .map(post -> PostSummary.of(post, liked.contains(post.getId())))
            .toList(),
        slice.getNumber(),
        slice.getSize(),
        slice.hasNext(),
        false);
  }

  /**
   * 주제별 글 (WF-CMT-07). 피드와 같은 형식·정렬이고 차단한 회원의 글·숨긴 글·작성자가 삭제한 글은 뺀다. 로그인 필요. 없는 주제는 404다.
   */
  public FeedPage getTopicPosts(
      Long viewerId, Long topicId, CommunityPostSort sort, int page, int size) {
    if (!topicRepository.existsById(topicId)) {
      throw CommunityException.topicNotFound();
    }
    Pageable pageable =
        PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, MAX_PAGE_SIZE), sort.toSort());
    Slice<CommunityPost> slice = postRepository.findByTopic(topicId, viewerId, pageable);
    Set<Long> liked = likedPostIds(viewerId, slice.getContent());
    return new FeedPage(
        slice.getContent().stream()
            .map(post -> PostSummary.of(post, liked.contains(post.getId())))
            .toList(),
        slice.getNumber(),
        slice.getSize(),
        slice.hasNext(),
        false);
  }

  /** 조회 기록 시각을 저장하지 않으므로 48시간은 작성 시각 기준이다. */
  public PopularPosts getPopular(Long viewerId) {
    Instant since = clock.instant().minus(POPULAR_WINDOW);
    return new PopularPosts(
        postRepository.findPopular(viewerId, since, Limit.of(POPULAR_SIZE)).stream()
            .map(PopularPost::of)
            .toList());
  }

  private Set<Long> likedPostIds(Long viewerId, List<CommunityPost> posts) {
    if (viewerId == null || posts.isEmpty()) {
      return Set.of();
    }
    List<Long> postIds = posts.stream().map(CommunityPost::getId).toList();
    return new HashSet<>(likeRepository.findLikedPostIds(viewerId, postIds));
  }
}
