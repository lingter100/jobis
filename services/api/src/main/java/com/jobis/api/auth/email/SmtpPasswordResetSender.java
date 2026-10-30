package com.jobis.api.auth.email;

import com.jobis.api.auth.config.PasswordResetProperties;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Properties;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Component;

@Component
public class SmtpPasswordResetSender implements PasswordResetSender {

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
  }

  @Override
  public void send(String email, String rawToken) {
    if (!properties.enabled()
        || blank(properties.smtpHost())
        || blank(properties.from())
        || blank(properties.webBaseUrl())) {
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
      throw new IllegalStateException("비밀번호 재설정 메일을 보낼 수 없습니다.", exception);
    }
  }

  private static boolean blank(String value) {
    return value == null || value.isBlank();
  }
}
