package com.jobis.api.inquiry;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 문의 답변 등록 안내 메일 (WF-SUP-03). SMTP 서버 값은 이메일 인증·비밀번호 재설정과 같은 SMTP_* 환경변수를 쓴다.
 *
 * @param enabled 끄면 메일을 보내지 않고 서비스 알림만 남긴다
 * @param webBaseUrl 메일의 "내 문의 내역" 링크에 쓸 웹 주소
 */
@ConfigurationProperties("jobis.inquiry.answer-mail")
public record InquiryAnswerMailProperties(
    boolean enabled,
    String webBaseUrl,
    String from,
    String smtpHost,
    int smtpPort,
    String smtpUsername,
    String smtpPassword,
    boolean smtpAuth,
    boolean smtpStartTls) {

  public InquiryAnswerMailProperties {
    if (webBaseUrl == null || webBaseUrl.isBlank()) webBaseUrl = "http://localhost:3000";
    if (smtpPort < 1 || smtpPort > 65535) smtpPort = 587;
  }
}
