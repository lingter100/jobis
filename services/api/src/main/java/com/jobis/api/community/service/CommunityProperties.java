package com.jobis.api.community.service;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 커뮤니티 설정 (요구사항 5.14.1절). 값이 비었거나 0 이하이면 기본값을 쓴다.
 *
 * @param viewRetention 글 조회 기록 보관 기간. 최근 인기글 계산에 쓸 수 있게 기본 7일 남긴다
 * @param rateLimitEnabled 도배 방지(작성 간격·하루 한도·같은 내용·주제 생성 한도)를 켤지. 기본 켬
 * @param postInterval 같은 회원의 글 작성 간격. 기본 30초
 * @param postDailyLimit 한 회원이 한국 날짜 하루에 쓸 수 있는 글 수. 기본 20
 * @param duplicatePostWindow 같은 제목·본문의 글을 다시 쓸 수 없는 기간. 기본 24시간
 * @param commentInterval 같은 회원의 댓글 작성 간격. 기본 10초
 * @param commentDailyLimit 한 회원이 한국 날짜 하루에 쓸 수 있는 댓글 수. 기본 100
 * @param duplicateCommentWindow 같은 글에 같은 댓글을 다시 쓸 수 없는 기간. 기본 10분
 * @param topicDailyLimit 한 회원이 한국 날짜 하루에 새로 만들 수 있는 주제 수. 기본 5
 */
@ConfigurationProperties("jobis.community")
public record CommunityProperties(
    Duration viewRetention,
    Boolean rateLimitEnabled,
    Duration postInterval,
    Integer postDailyLimit,
    Duration duplicatePostWindow,
    Duration commentInterval,
    Integer commentDailyLimit,
    Duration duplicateCommentWindow,
    Integer topicDailyLimit) {

  public CommunityProperties {
    viewRetention = days(viewRetention, Duration.ofDays(7));
    rateLimitEnabled = rateLimitEnabled == null || rateLimitEnabled;
    postInterval = positive(postInterval, Duration.ofSeconds(30));
    postDailyLimit = positive(postDailyLimit, 20);
    duplicatePostWindow = positive(duplicatePostWindow, Duration.ofHours(24));
    commentInterval = positive(commentInterval, Duration.ofSeconds(10));
    commentDailyLimit = positive(commentDailyLimit, 100);
    duplicateCommentWindow = positive(duplicateCommentWindow, Duration.ofMinutes(10));
    topicDailyLimit = positive(topicDailyLimit, 5);
  }

  private static Duration days(Duration value, Duration fallback) {
    return value == null || value.toDays() < 1 ? fallback : value;
  }

  private static Duration positive(Duration value, Duration fallback) {
    return value == null || value.isNegative() || value.isZero() ? fallback : value;
  }

  private static Integer positive(Integer value, int fallback) {
    return value == null || value < 1 ? fallback : value;
  }
}
