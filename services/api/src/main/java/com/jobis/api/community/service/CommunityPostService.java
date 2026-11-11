package com.jobis.api.community.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.community.domain.CommunityPollOption;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.domain.CommunityTopic;
import com.jobis.api.community.domain.PostMemberId;
import com.jobis.api.community.domain.PostType;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityPollOptionRepository;
import com.jobis.api.community.repository.CommunityPostLikeRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.repository.CommunityPostViewRepository;
import com.jobis.api.community.service.CommunityViews.PollView;
import com.jobis.api.community.service.CommunityViews.PostDetail;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashSet;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 글·투표 작성, 상세 조회, 본인 글 삭제(숨김). 글 수정은 제공하지 않는다(요구사항 5.14.1절). */
@Service
public class CommunityPostService {

  static final int MIN_POLL_OPTIONS = 2;
  static final int MAX_POLL_OPTIONS = 5;

  /** 조회 수의 "하루"는 한국 시간 자정 기준이다(요구사항 5.14.1절). */
  static final ZoneId KOREA = ZoneId.of("Asia/Seoul");

  private final CommunityPostRepository postRepository;
  private final CommunityPollOptionRepository pollOptionRepository;
  private final CommunityPostLikeRepository likeRepository;
  private final CommunityPostViewRepository viewRepository;
  private final CommunityPollService pollService;
  private final MemberRepository memberRepository;
  private final CommunityTopicService topicService;
  private final CommunityRateLimiter rateLimiter;
  private final Clock clock;

  public CommunityPostService(
      CommunityPostRepository postRepository,
      CommunityPollOptionRepository pollOptionRepository,
      CommunityPostLikeRepository likeRepository,
      CommunityPostViewRepository viewRepository,
      CommunityPollService pollService,
      MemberRepository memberRepository,
      CommunityTopicService topicService,
      CommunityRateLimiter rateLimiter,
      Clock clock) {
    this.postRepository = postRepository;
    this.pollOptionRepository = pollOptionRepository;
    this.likeRepository = likeRepository;
    this.viewRepository = viewRepository;
    this.pollService = pollService;
    this.memberRepository = memberRepository;
    this.topicService = topicService;
    this.rateLimiter = rateLimiter;
    this.clock = clock;
  }

  /**
   * 조회 수는 회원이 같은 글을 한국 날짜 하루에 한 번만 올리고, 작성자 본인의 조회는 세지 않는다(요구사항 5.14.1절). 없는 글·숨긴 글·조회자가
   * 차단한 회원의 글은 404이며 조회 기록도 남기지 않는다.
   */
  @Transactional
  public PostDetail getDetail(Long postId, Long viewerId) {
    CommunityPost visible =
        postRepository
            .findVisibleToViewer(postId, viewerId)
            .orElseThrow(CommunityException::postNotFound);
    if (!visible.getAuthor().getId().equals(viewerId)) {
      countView(postId, viewerId);
    }
    CommunityPost post =
        postRepository.findVisibleById(postId).orElseThrow(CommunityException::postNotFound);
    boolean likedByMe = likeRepository.existsById(new PostMemberId(postId, viewerId));
    PollView poll = post.getType() == PostType.POLL ? pollService.view(postId, viewerId) : null;
    return PostDetail.of(post, likedByMe, poll);
  }

  private void countView(Long postId, Long viewerId) {
    Instant now = clock.instant();
    if (viewRepository.insertIfAbsent(postId, viewerId, viewDate(now), now) == 1
        && postRepository.incrementViewCount(postId) == 0) {
      // 확인과 증가 사이에 숨겨지거나 삭제된 글이다. 조회 기록도 함께 되돌린다.
      throw CommunityException.postNotFound();
    }
  }

  /** 조회 기록의 날짜(한국 날짜) */
  static LocalDate viewDate(Instant instant) {
    return LocalDate.ofInstant(instant, KOREA);
  }

  /**
   * 작성자 본인의 글을 삭제(숨김)한다. 행은 지우지 않고 author_deleted_at만 기록하며 되돌리지 않는다. 남의 글이면 403, 없는 글이면
   * 404다. 이미 삭제했거나 관리자가 숨긴 글이어도 오류 없이 삭제 상태로 둔다.
   */
  @Transactional
  public void deleteByAuthor(Long postId, Long memberId) {
    CommunityPost post =
        postRepository.findById(postId).orElseThrow(CommunityException::postNotFound);
    if (!post.getAuthor().getId().equals(memberId)) {
      throw CommunityException.notPostAuthor();
    }
    post.deleteByAuthor(clock.instant());
  }

  /** 작성자는 요청 본문이 아니라 인증 세션의 회원이다. 주제 이름(선택)은 같은 주제가 있으면 재사용하고 없으면 만든다. */
  @Transactional
  public Long create(
      Long authorId,
      PostType type,
      String rawTitle,
      String rawBody,
      List<String> rawOptions,
      String topicName) {
    String title = rawTitle.strip();
    String body = rawBody == null ? "" : rawBody.strip();
    List<String> options =
        rawOptions == null ? List.of() : rawOptions.stream().map(String::strip).toList();

    if (title.isEmpty()) {
      throw CommunityException.invalidField("title", "제목을 입력해 주세요.");
    }
    if (type == PostType.NORMAL) {
      if (body.isEmpty()) {
        throw CommunityException.invalidField("body", "본문을 입력해 주세요.");
      }
      if (!options.isEmpty()) {
        throw CommunityException.invalidField("options", "일반 글에는 선택지를 넣을 수 없습니다.");
      }
    } else {
      validatePollOptions(options);
    }

    Member author = memberRepository.getReferenceById(authorId);
    Instant now = clock.instant();
    // 입력값 오류(400)를 먼저 알려 주고, 올바른 글만 도배 여부를 본다.
    rateLimiter.checkPost(authorId, title, body, now);
    CommunityTopic topic = topicService.resolve(topicName, authorId, now);
    CommunityPost post =
        postRepository.save(new CommunityPost(author, topic, type, title, body, now));
    for (int i = 0; i < options.size(); i++) {
      short sortOrder = (short) (i + 1);
      pollOptionRepository.save(new CommunityPollOption(post, sortOrder, options.get(i), now));
    }
    return post.getId();
  }

  private static void validatePollOptions(List<String> options) {
    if (options.size() < MIN_POLL_OPTIONS || options.size() > MAX_POLL_OPTIONS) {
      throw CommunityException.invalidField("options", "선택지는 2개 이상 5개 이하로 입력해 주세요.");
    }
    if (options.stream().anyMatch(String::isEmpty)) {
      throw CommunityException.invalidField("options", "선택지 내용을 입력해 주세요.");
    }
    if (new HashSet<>(options).size() != options.size()) {
      throw CommunityException.invalidField("options", "같은 선택지를 두 번 넣을 수 없습니다.");
    }
  }
}
