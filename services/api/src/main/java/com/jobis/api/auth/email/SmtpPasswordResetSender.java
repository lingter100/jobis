package com.jobis.api.auth.email;

import com.jobis.api.auth.config.PasswordResetProperties;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Properties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Component;

@Component
public class SmtpPasswordResetSender implements PasswordResetSender {

  private static final Logger log = LoggerFactory.getLogger(SmtpPasswordResetSender.class);

  private final PasswordResetProperties properties;
  private final JavaMailSenderImpl mailSender;

  public SmtpPasswordResetSender(PasswordResetProperties properties) {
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

    // 보낼 수 없는 설정이면 재설정 요청을 503으로 거절한다. 화면에는 이유를 알리지 않으므로 시작할 때 남긴다.
    if (!properties.enabled()) {
      log.info("비밀번호 재설정 메일 발송이 꺼져 있습니다(PASSWORD_RESET_ENABLED). 재설정 요청을 거절합니다.");
    } else if (!available()) {
      log.warn(
          "비밀번호 재설정 메일을 보낼 수 없는 설정입니다. SMTP_HOST와 PASSWORD_RESET_FROM을 확인해 주세요.");
    }
  }

  @Override
  public boolean available() {
    return properties.enabled()
        && !blank(properties.smtpHost())
        && !blank(properties.from())
        && !blank(properties.webBaseUrl());
  }

  @Override
  public void send(String email, String rawToken) {
    if (!available()) {
      throw new IllegalStateException("비밀번호 재설정 메일 설정이 완료되지 않았습니다.");
    }
    String link =
        properties.webBaseUrl().replaceAll("/+$", "")
            + "/auth/reset-password?token="
            + URLEncoder.encode(rawToken, StandardCharsets.UTF_8);
    SimpleMailMessage message = new SimpleMailMessage();
    message.setFrom(properties.from());
    message.setTo(email);
    message.setSubject("[Jobis] 비밀번호 재설정");
    message.setText(
        "아래 링크를 열어 Jobis 비밀번호를 재설정해 주세요.\n\n"
            + link
            + "\n\n이 링크는 "
            + properties.tokenDuration().toMinutes()
            + "분 동안 한 번만 사용할 수 있습니다. 요청하지 않았다면 이 메일을 무시해 주세요.");
    try {
      mailSender.send(message);
    } catch (MailException exception) {
      log.warn("비밀번호 재설정 메일 발송에 실패했습니다. 원인: {}", MailFailures.describe(exception));
      throw new IllegalStateException("비밀번호 재설정 메일을 보낼 수 없습니다.", exception);
    }
  }

  private static boolean blank(String value) {
    return value == null || value.isBlank();
  }
}
