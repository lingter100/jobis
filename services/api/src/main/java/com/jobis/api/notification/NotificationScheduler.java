package com.jobis.api.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration
@EnableScheduling
@ConditionalOnProperty(
    name = "jobis.notifications.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class NotificationScheduler {
  private static final Logger log = LoggerFactory.getLogger(NotificationScheduler.class);
  private final NotificationService service;

  public NotificationScheduler(NotificationService service) {
    this.service = service;
  }

  @Scheduled(fixedDelayString = "${NOTIFICATION_SCAN_DELAY_MS:300000}", initialDelay = 10000)
  public void generateDeadlineNotifications() {
    try {
      service.generatePending();
    } catch (RuntimeException error) {
      // 공고 본문·계정 정보·DB 연결 문자열을 로그에 남기지 않고 다음 주기에 재시도한다.
      log.warn("즐겨찾기 마감 알림 생성 실패. 다음 주기에 재시도합니다. 오류 유형={}", error.getClass().getSimpleName());
    }
  }
}
