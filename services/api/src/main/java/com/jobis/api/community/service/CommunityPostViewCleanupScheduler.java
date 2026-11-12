package com.jobis.api.community.service;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** 매일 새벽 오래된 글 조회 기록 정리. 문의(03:30)·공지(03:40) 정리와 겹치지 않게 03:50에 돈다. 테스트에서는 꺼 둔다. */
@Configuration
@EnableScheduling
@ConditionalOnProperty(
    name = "jobis.community.view-cleanup-enabled",
    havingValue = "true",
    matchIfMissing = true)
public class CommunityPostViewCleanupScheduler {

  private static final Logger log =
      LoggerFactory.getLogger(CommunityPostViewCleanupScheduler.class);

  private final CommunityPostViewCleanupService cleanupService;
  private final Clock clock;

  public CommunityPostViewCleanupScheduler(
      CommunityPostViewCleanupService cleanupService, Clock clock) {
    this.cleanupService = cleanupService;
    this.clock = clock;
  }

  @Scheduled(cron = "${COMMUNITY_VIEW_CLEANUP_CRON:0 50 3 * * *}", zone = "Asia/Seoul")
  public void cleanUp() {
    try {
      int deleted = cleanupService.run(clock.instant());
      // 회원·글 정보는 남기지 않고 건수만 기록한다.
      log.info("글 조회 기록 정리 완료. 삭제={}건", deleted);
    } catch (RuntimeException error) {
      log.warn("글 조회 기록 정리 실패. 다음 날 다시 시도합니다. 오류 유형={}", error.getClass().getSimpleName());
    }
  }
}
