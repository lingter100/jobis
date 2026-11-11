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
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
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

  /** 인기글 점수는 작성 후 24시간마다 절반이 된다 (S15P31B103-288). */
  static final Duration POPULAR_HALF_LIFE = Duration.ofHours(24);

  /**
   * 감쇠를 계산할 후보 수. 기본 점수 상위만 가져와 응답 시간을 일정하게 둔다. 기간 안 최대 감쇠가 1/4이라 기간 안 글이 이보다 훨씬 많을 때만 후보 밖의
   * 새 글이 빠질 수 있다.
   */
  static final int POPULAR_CANDIDATES = 200;

  static final int MIN_SEARCH_LENGTH = 2;
  static final int MAX_SEARCH_LENGTH = 50;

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

  /**
   * 글 검색 (S15P31B103-288). 앞뒤 공백을 지우고 연속 공백을 한 칸으로 정리한 검색어(2~50자)를 제목·본문·주제 이름에서 대소문자 없이 찾는다.
   * 최신순 고정이고 피드와 같은 차단·관리자 숨김·작성자 삭제 조건을 쓴다. 로그인 필요.
   */
  public FeedPage search(Long viewerId, String rawQuery, int page, int size) {
    String query = CommunityTopicService.clean(rawQuery);
    int length = query.codePointCount(0, query.length());
    if (length < MIN_SEARCH_LENGTH || length > MAX_SEARCH_LENGTH) {
      throw CommunityException.invalidField("q", "검색어는 2자 이상 50자 이하로 입력해 주세요.");
    }
    Pageable pageable = PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, MAX_PAGE_SIZE));
    Slice<CommunityPost> slice = postRepository.search(likePattern(query), viewerId, pageable);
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

  /** 검색어를 문자 그대로 찾도록 LIKE 특수 문자를 이스케이프한다. 이스케이프 문자는 {@code !}다. */
  static String likePattern(String query) {
    String escaped =
        query
            .toLowerCase(Locale.ROOT)
            .replace("!", "!!")
            .replace("%", "!%")
            .replace("_", "!_");
    return "%" + escaped + "%";
  }

  /**
   * 작성 48시간 안의 글을 감쇠 점수 순으로 10개 보여 준다. 감쇠 점수 = (좋아요×3 + 댓글×2 + 조회) × 0.5^(경과 시간 / 24시간)이고
   * 같으면 최신 글이 앞선다 (요구사항 5.14.1절). 지수 계산은 DB마다 다를 수 있어 서버에서 한다. 주제(topicId)를 주면 그 주제의 글만 같은
   * 기준으로 고르고, 없는 주제는 404다 (WF-CMT-07).
   */
  public PopularPosts getPopular(Long viewerId, Long topicId) {
    Instant now = clock.instant();
    Instant since = now.minus(POPULAR_WINDOW);
    Limit candidateLimit = Limit.of(POPULAR_CANDIDATES);
    List<CommunityPost> candidates;
    if (topicId == null) {
      candidates = postRepository.findPopularCandidates(viewerId, since, candidateLimit);
    } else {
      if (!topicRepository.existsById(topicId)) {
        throw CommunityException.topicNotFound();
      }
      candidates =
          postRepository.findPopularCandidatesByTopic(topicId, viewerId, since, candidateLimit);
    }
    return new PopularPosts(
        candidates.stream()
            .sorted(
                Comparator.comparingDouble((CommunityPost post) -> decayedScore(post, now))
                    .reversed()
                    .thenComparing(CommunityPost::getId, Comparator.reverseOrder()))
            .limit(POPULAR_SIZE)
            .map(PopularPost::of)
            .toList());
  }

  /** 기본 점수에 작성 후 경과 시간만큼 감쇠를 곱한다. 작성 시각이 기준 시각보다 늦으면(시계 차이) 감쇠하지 않는다. */
  static double decayedScore(CommunityPost post, Instant now) {
    long base = post.getLikeCount() * 3L + post.getCommentCount() * 2L + post.getViewCount();
    long ageMillis = Math.max(0, Duration.between(post.getCreatedAt(), now).toMillis());
    return base * Math.pow(0.5, (double) ageMillis / POPULAR_HALF_LIFE.toMillis());
  }

  private Set<Long> likedPostIds(Long viewerId, List<CommunityPost> posts) {
    if (viewerId == null || posts.isEmpty()) {
      return Set.of();
    }
    List<Long> postIds = posts.stream().map(CommunityPost::getId).toList();
    return new HashSet<>(likeRepository.findLikedPostIds(viewerId, postIds));
  }
}
