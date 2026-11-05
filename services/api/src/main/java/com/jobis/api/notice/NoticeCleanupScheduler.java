package com.jobis.api.notice;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** 매일 새벽 삭제 대기 공지 정리. 문의 정리(03:30)와 겹치지 않게 03:40에 돈다. 테스트에서는 꺼 둔다. */
@Configuration
@EnableScheduling
@ConditionalOnProperty(
    name = "jobis.notice.cleanup-enabled",
    havingValue = "true",
    matchIfMissing = true)
public class NoticeCleanupScheduler {

  private static final Logger log = LoggerFactory.getLogger(NoticeCleanupScheduler.class);

  private final NoticeCleanupService cleanupService;
  private final Clock clock;

  public NoticeCleanupScheduler(NoticeCleanupService cleanupService, Clock clock) {
    this.cleanupService = cleanupService;
    this.clock = clock;
  }

  @Scheduled(cron = "${NOTICE_CLEANUP_CRON:0 40 3 * * *}", zone = "Asia/Seoul")
  public void cleanUp() {
    try {
      int deleted = cleanupService.run(clock.instant());
      log.info("공지 정리 완료. 삭제={}건", deleted);
    } catch (RuntimeException error) {
      log.warn("공지 정리 실패. 다음 날 다시 시도합니다. 오류 유형={}", error.getClass().getSimpleName());
    }
  }
}
