package com.jobis.api.admin.member;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** 기간 정지 자동 해제. 기본 10분마다 돈다. 테스트에서는 꺼 둔다 (ADR-0087). */
@Configuration
@EnableScheduling
@ConditionalOnProperty(
    name = "jobis.member-sanction.release-enabled",
    havingValue = "true",
    matchIfMissing = true)
public class MemberSanctionScheduler {

  private static final Logger log = LoggerFactory.getLogger(MemberSanctionScheduler.class);

  private final MemberSanctionService sanctionService;
  private final Clock clock;

  public MemberSanctionScheduler(MemberSanctionService sanctionService, Clock clock) {
    this.sanctionService = sanctionService;
    this.clock = clock;
  }

  @Scheduled(cron = "${MEMBER_SANCTION_RELEASE_CRON:0 */10 * * * *}", zone = "Asia/Seoul")
  public void releaseExpired() {
    try {
      int released = sanctionService.releaseExpired(clock.instant());
      if (released > 0) {
        // 회원 정보는 남기지 않고 건수만 기록한다.
        log.info("기간 정지 자동 해제 완료. 해제={}건", released);
      }
    } catch (RuntimeException error) {
      log.warn("기간 정지 자동 해제 실패. 다음 주기에 다시 시도합니다. 오류 유형={}", error.getClass().getSimpleName());
    }
  }
}
