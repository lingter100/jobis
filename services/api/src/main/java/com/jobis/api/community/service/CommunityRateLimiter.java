package com.jobis.api.community.service;

import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityCommentRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.repository.CommunityTopicRepository;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import org.springframework.stereotype.Component;

/**
 * 커뮤니티 도배 방지 (S15P31B103-288, 요구사항 5.14.1절). 글·댓글의 작성 간격과 한국 날짜 하루 한도, 같은 내용 반복, 새 주제 생성 한도를
 * 확인하고 넘으면 429를 던진다. 서버가 여러 대여도 같은 결과가 나오도록 메모리 카운터 대신 이미 저장된 글·댓글·주제를 센다. 동시에 들어온 요청
 * 두 개가 함께 통과할 수는 있다. 숨김·삭제한 글과 숨긴 댓글도 센다(삭제로 한도를 되돌리지 않는다).
 */
@Component
public class CommunityRateLimiter {

  private final CommunityPostRepository postRepository;
  private final CommunityCommentRepository commentRepository;
  private final CommunityTopicRepository topicRepository;
  private final CommunityProperties properties;

  public CommunityRateLimiter(
      CommunityPostRepository postRepository,
      CommunityCommentRepository commentRepository,
      CommunityTopicRepository topicRepository,
      CommunityProperties properties) {
    this.postRepository = postRepository;
    this.commentRepository = commentRepository;
    this.topicRepository = topicRepository;
    this.properties = properties;
  }

  /** 글 작성 전. 제목·본문은 입력 검증을 마친(앞뒤 공백을 지운) 값이다. */
  void checkPost(Long memberId, String title, String body, Instant now) {
    if (!properties.rateLimitEnabled()) {
      return;
    }
    Duration interval = properties.postInterval();
    Instant last = postRepository.findLastCreatedAt(memberId);
    if (last != null && last.plus(interval).isAfter(now)) {
      throw CommunityException.rateLimited(
          "POST_INTERVAL",
          "글은 %d초에 한 번 쓸 수 있어요. 잠시 후 다시 등록해 주세요.".formatted(interval.toSeconds()),
          secondsUntil(now, last.plus(interval)),
          null);
    }
    int dailyLimit = properties.postDailyLimit();
    if (postRepository.countByAuthorSince(memberId, startOfToday(now)) >= dailyLimit) {
      throw CommunityException.rateLimited(
          "POST_DAILY_LIMIT",
          "글은 하루 %d개까지 쓸 수 있어요. 내일 다시 등록해 주세요.".formatted(dailyLimit),
          secondsUntil(now, startOfTomorrow(now)),
          null);
    }
    Duration window = properties.duplicatePostWindow();
    String titleKey = sameContentKey(title);
    String bodyKey = sameContentKey(body);
    for (CommunityPost recent : postRepository.findByAuthorSince(memberId, now.minus(window))) {
      if (sameContentKey(recent.getTitle()).equals(titleKey)
          && sameContentKey(recent.getBody()).equals(bodyKey)) {
        throw CommunityException.rateLimited(
            "DUPLICATE_POST",
            "최근 %d시간 안에 같은 제목과 본문의 글을 이미 올렸어요.".formatted(window.toHours()),
            secondsUntil(now, recent.getCreatedAt().plus(window)),
            null);
      }
    }
  }

  /** 댓글 작성 전. 본문은 입력 검증을 마친 값이다. */
  void checkComment(Long memberId, Long postId, String body, Instant now) {
    if (!properties.rateLimitEnabled()) {
      return;
    }
    Duration interval = properties.commentInterval();
    Instant last = commentRepository.findLastCreatedAt(memberId);
    if (last != null && last.plus(interval).isAfter(now)) {
      throw CommunityException.rateLimited(
          "COMMENT_INTERVAL",
          "댓글은 %d초에 한 번 쓸 수 있어요. 잠시 후 다시 등록해 주세요.".formatted(interval.toSeconds()),
          secondsUntil(now, last.plus(interval)),
          null);
    }
    int dailyLimit = properties.commentDailyLimit();
    if (commentRepository.countByAuthorSince(memberId, startOfToday(now)) >= dailyLimit) {
      throw CommunityException.rateLimited(
          "COMMENT_DAILY_LIMIT",
          "댓글은 하루 %d개까지 쓸 수 있어요. 내일 다시 등록해 주세요.".formatted(dailyLimit),
          secondsUntil(now, startOfTomorrow(now)),
          null);
    }
    Duration window = properties.duplicateCommentWindow();
    String key = sameContentKey(body);
    boolean repeated =
        commentRepository.findBodiesOnPostSince(memberId, postId, now.minus(window)).stream()
            .anyMatch(previous -> sameContentKey(previous).equals(key));
    if (repeated) {
      throw CommunityException.rateLimited(
          "DUPLICATE_COMMENT",
          "이 글에 같은 댓글을 %d분 안에 이미 남겼어요.".formatted(window.toMinutes()),
          window.toSeconds(),
          null);
    }
  }

  /** 새 주제를 만들기 직전. 기존 주제를 고르는 것은 제한하지 않는다. */
  void checkTopicCreation(Long memberId, Instant now) {
    if (!properties.rateLimitEnabled()) {
      return;
    }
    int dailyLimit = properties.topicDailyLimit();
    if (topicRepository.countCreatedSince(memberId, startOfToday(now)) >= dailyLimit) {
      throw CommunityException.rateLimited(
          "TOPIC_DAILY_LIMIT",
          "새 주제는 하루 %d개까지 만들 수 있어요. 있는 주제를 고르거나 내일 다시 만들어 주세요."
              .formatted(dailyLimit),
          secondsUntil(now, startOfTomorrow(now)),
          "topicName");
    }
  }

  /** 같은 내용 판단: 앞뒤 공백을 지우고 연속 공백(줄바꿈 포함)을 한 칸으로 줄인 값이 같으면 같은 내용이다. */
  static String sameContentKey(String text) {
    return CommunityTopicService.clean(text);
  }

  private static Instant startOfToday(Instant now) {
    return LocalDate.ofInstant(now, CommunityPostService.KOREA)
        .atStartOfDay(CommunityPostService.KOREA)
        .toInstant();
  }

  private static Instant startOfTomorrow(Instant now) {
    return LocalDate.ofInstant(now, CommunityPostService.KOREA)
        .plusDays(1)
        .atStartOfDay(CommunityPostService.KOREA)
        .toInstant();
  }

  private static long secondsUntil(Instant now, Instant until) {
    return (Duration.between(now, until).toMillis() + 999) / 1000;
  }
}
