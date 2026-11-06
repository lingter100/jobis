package com.jobis.api.inquiry;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** 매일 새벽 문의 자동 종료·삭제. 테스트에서는 꺼 둔다. */
@Configuration
@EnableScheduling
@ConditionalOnProperty(
    name = "jobis.inquiry.cleanup-enabled",
    havingValue = "true",
    matchIfMissing = true)
public class InquiryCleanupScheduler {

  private static final Logger log = LoggerFactory.getLogger(InquiryCleanupScheduler.class);

  private final InquiryCleanupService cleanupService;
  private final Clock clock;

  public InquiryCleanupScheduler(InquiryCleanupService cleanupService, Clock clock) {
    this.cleanupService = cleanupService;
    this.clock = clock;
  }

  @Scheduled(cron = "${INQUIRY_CLEANUP_CRON:0 30 3 * * *}", zone = "Asia/Seoul")
  public void cleanUp() {
    try {
      InquiryCleanupService.Result result = cleanupService.run(clock.instant());
      // 문의 내용·회원 정보는 남기지 않고 건수만 기록한다.
      log.info(
          "문의 정리 완료. 자동 종료={}건, 탈퇴 회원 종료={}건, 삭제={}건",
          result.autoClosed(),
          result.withdrawnClosed(),
          result.deleted());
    } catch (RuntimeException error) {
      log.warn("문의 정리 실패. 다음 날 다시 시도합니다. 오류 유형={}", error.getClass().getSimpleName());
    }
  }
}
