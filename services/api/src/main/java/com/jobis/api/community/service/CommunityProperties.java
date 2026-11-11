package com.jobis.api.community.service;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 커뮤니티 설정 (요구사항 5.14.1절).
 *
 * @param viewRetention 글 조회 기록 보관 기간. 최근 인기글 계산에 쓸 수 있게 기본 7일 남긴다
 */
@ConfigurationProperties("jobis.community")
public record CommunityProperties(Duration viewRetention) {

  public CommunityProperties {
    if (viewRetention == null || viewRetention.toDays() < 1) {
      viewRetention = Duration.ofDays(7);
    }
  }
}
