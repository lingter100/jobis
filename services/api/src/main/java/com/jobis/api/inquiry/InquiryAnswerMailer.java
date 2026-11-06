package com.jobis.api.inquiry;

import java.util.Properties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Component;

/**
 * 답변이 등록됐다는 안내 메일. 답변 본문·문의 내용은 넣지 않고 내 문의 내역 링크만 보낸다. 설정이 없거나 발송에 실패해도 답변 등록은 그대로
 * 성공으로 두고 서버 로그에만 남긴다.
 */
@Component
public class InquiryAnswerMailer {

  private static final Logger log = LoggerFactory.getLogger(InquiryAnswerMailer.class);

  private final InquiryAnswerMailProperties properties;
  private final JavaMailSenderImpl mailSender;

  public InquiryAnswerMailer(InquiryAnswerMailProperties properties) {
    this.properties = properties;
    this.mailSender = new JavaMailSenderImpl();
    mailSender.setHost(properties.smtpHost() == null ? "" : properties.smtpHost());
    mailSender.setPort(properties.smtpPort());
    mailSender.setUsername(properties.smtpUsername());
    mailSender.setPassword(properties.smtpPassword());
    Properties javaMail = mailSender.getJavaMailProperties();
    javaMail.put("mail.smtp.auth", Boolean.toString(properties.smtpAuth()));
    javaMail.put("mail.smtp.starttls.enable", Boolean.toString(properties.smtpStartTls()));
    javaMail.put("mail.smtp.starttls.required", Boolean.toString(properties.smtpStartTls()));
    javaMail.put("mail.smtp.connectiontimeout", "5000");
    javaMail.put("mail.smtp.timeout", "5000");
    javaMail.put("mail.smtp.writetimeout", "5000");
  }

  public void sendAnswered(String email, String inquiryNo, Long inquiryId) {
    if (!properties.enabled() || blank(properties.smtpHost()) || blank(properties.from())) {
      return;
    }
    String link =
        properties.webBaseUrl().replaceAll("/+$", "")
            + "/support/?tab=inquiry&inquiry="
            + inquiryId;
    SimpleMailMessage message = new SimpleMailMessage();
    message.setFrom(properties.from());
    message.setTo(email);
    message.setSubject("[Jobis] 문의에 답변이 등록되었습니다");
    message.setText(
        "문의(접수번호 "
            + inquiryNo
            + ")에 답변이 등록되었습니다.\n\n"
            + "답변 내용은 Jobis에 로그인한 뒤 고객센터의 1:1 문의에서 확인해 주세요.\n"
            + link
            + "\n\n이 메일은 발신 전용입니다.");
    try {
      mailSender.send(message);
    } catch (MailException exception) {
      // 받는 사람 주소·문의 내용은 남기지 않는다.
      log.warn("문의 답변 안내 메일 발송 실패. 문의 ID={}, 오류 유형={}", inquiryId, exception.getClass().getSimpleName());
    }
  }

  private static boolean blank(String value) {
    return value == null || value.isBlank();
  }
}
