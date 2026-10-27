package com.jobis.api.careermaterial;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration
@EnableScheduling
@ConditionalOnProperty(
    name = "jobis.career-materials.purge-enabled",
    havingValue = "true",
    matchIfMissing = true)
public class MaterialPurgeScheduler {
  private static final Logger log = LoggerFactory.getLogger(MaterialPurgeScheduler.class);
  private final MaterialPurgeService service;

  public MaterialPurgeScheduler(MaterialPurgeService service) {
    this.service = service;
  }

  @Scheduled(fixedDelayString = "${CAREER_PURGE_DELAY_MS:3600000}", initialDelay = 60000)
  public void purge() {
    try {
      service.purgeExpired();
    } catch (RuntimeException e) {
      log.warn("만료된 이력 첨부 정리 실패. 다음 주기에 재시도합니다. 오류 유형={}", e.getClass().getSimpleName());
    }
  }
}
