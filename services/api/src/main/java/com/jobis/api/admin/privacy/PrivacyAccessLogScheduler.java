package com.jobis.api.admin.privacy;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** 보관 기간(2년)이 지난 개인정보 조회 기록 정리. 매일 04:10에 돈다. 테스트에서는 꺼 둔다 (ADR-0088). */
@Configuration
@EnableScheduling
@ConditionalOnProperty(
    name = "jobis.privacy-access-log.purge-enabled",
    havingValue = "true",
    matchIfMissing = true)
public class PrivacyAccessLogScheduler {

  private static final Logger log = LoggerFactory.getLogger(PrivacyAccessLogScheduler.class);

  private final PrivacyAccessLogService logService;
  private final Clock clock;

  public PrivacyAccessLogScheduler(PrivacyAccessLogService logService, Clock clock) {
    this.logService = logService;
    this.clock = clock;
  }

  @Scheduled(cron = "${PRIVACY_ACCESS_LOG_PURGE_CRON:0 10 4 * * *}", zone = "Asia/Seoul")
  public void purge() {
    try {
      int deleted = logService.purgeExpired(clock.instant());
      log.info("개인정보 조회 기록 정리 완료. 삭제={}건", deleted);
    } catch (RuntimeException error) {
      log.warn("개인정보 조회 기록 정리 실패. 다음 날 다시 시도합니다. 오류 유형={}", error.getClass().getSimpleName());
    }
  }
}
