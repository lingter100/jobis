package com.jobis.api.auth.email;

import com.jobis.api.auth.config.EmailVerificationProperties;
import com.jobis.api.auth.exception.AuthException;
import java.util.Properties;
import org.springframework.http.HttpStatus;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Component;

@Component
public class SmtpEmailVerificationSender implements EmailVerificationSender {

  private final EmailVerificationProperties properties;
  private final JavaMailSenderImpl mailSender;

  public SmtpEmailVerificationSender(EmailVerificationProperties properties) {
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
    send(
        email,
        "[Jobis] 이메일 인증",
        "/account/verify-email?token=" + rawToken,
        "아래 링크를 열어 Jobis 이메일 인증을 완료해 주세요.");
  }

  @Override
  public void sendSignup(String email, String rawToken) {
    send(
        email,
        "[Jobis] 회원가입 이메일 인증",
        "/auth?emailVerificationToken=" + rawToken,
        "아래 링크를 열어 Jobis 회원가입 이메일 인증을 완료해 주세요.");
  }

  private void send(String email, String subject, String pathWithToken, String instruction) {
    if (!properties.enabled()
        || blank(properties.smtpHost())
        || blank(properties.from())
        || blank(properties.webBaseUrl())) {
      throw unavailable();
    }
    String link = properties.webBaseUrl().replaceAll("/+$", "") + pathWithToken;
    SimpleMailMessage message = new SimpleMailMessage();
    message.setFrom(properties.from());
    message.setTo(email);
    message.setSubject(subject);
    message.setText(
        instruction
            + "\n\n"
            + link
            + "\n\n이 링크는 "
            + properties.tokenDuration().toMinutes()
            + "분 동안 한 번만 사용할 수 있습니다. 요청하지 않았다면 이 메일을 무시해 주세요.");
    try {
      mailSender.send(message);
    } catch (MailException exception) {
      throw unavailable();
    }
  }

  private static boolean blank(String value) {
    return value == null || value.isBlank();
  }

  private static AuthException unavailable() {
    return new AuthException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "EMAIL_DELIVERY_UNAVAILABLE",
        "인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }
}
