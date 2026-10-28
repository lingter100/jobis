package com.jobis.api.inquiry;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 문의 자동 종료·보관 기간 (ADR-0072). 30일은 기술 기본값이며 최종 기간은 TD-03에서 정한다.
 *
 * @param autoCloseAfter 마지막 답변 뒤 사용자 응답이 없으면 자동 종료할 때까지의 기간
 * @param retention 종료 뒤 문의·대화·첨부를 지울 때까지의 기간
 */
@ConfigurationProperties("jobis.inquiry")
public record InquiryProperties(Duration autoCloseAfter, Duration retention) {

  public InquiryProperties {
    if (autoCloseAfter == null || autoCloseAfter.isNegative() || autoCloseAfter.isZero()) {
      autoCloseAfter = Duration.ofDays(7);
    }
    if (retention == null || retention.isNegative() || retention.isZero()) {
      retention = Duration.ofDays(30);
    }
  }
}
