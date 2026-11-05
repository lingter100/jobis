package com.jobis.api.notice;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 삭제한 공지의 보관 기간 (WF-ADM-10).
 *
 * @param deletedRetention 삭제한 뒤 실제로 지울 때까지의 기간. 실수로 지운 공지를 DB에서 되살릴 수 있게 둔다
 */
@ConfigurationProperties("jobis.notice")
public record NoticeProperties(Duration deletedRetention) {

  public NoticeProperties {
    if (deletedRetention == null || deletedRetention.isNegative() || deletedRetention.isZero()) {
      deletedRetention = Duration.ofDays(10);
    }
  }
}
