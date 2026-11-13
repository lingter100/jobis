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

  @Override
  public void sendAlreadyRegistered(String email) {
    ensureConfigured();
    deliver(
        email,
        "[Jobis] 이미 가입된 이메일입니다",
        "이 이메일로 Jobis 회원가입 인증 요청이 들어왔지만, 이미 가입된 계정이 있습니다."
            + "\n\n아래 주소에서 로그인해 주세요. 비밀번호를 잊었다면 로그인 화면의 비밀번호 재설정을 이용해 주세요."
            + "\n\n"
            + webUrl("/auth")
            + "\n\n직접 요청하지 않았다면 이 메일을 무시해 주세요. 계정에는 아무 변화가 없습니다.");
  }

  private void send(String email, String subject, String pathWithToken, String instruction) {
    ensureConfigured();
    deliver(
        email,
        subject,
        instruction
            + "\n\n"
            + webUrl(pathWithToken)
            + "\n\n이 링크는 "
            + properties.tokenDuration().toMinutes()
            + "분 동안 한 번만 사용할 수 있습니다. 요청하지 않았다면 이 메일을 무시해 주세요.");
  }

  private void ensureConfigured() {
    if (!properties.enabled()
        || blank(properties.smtpHost())
        || blank(properties.from())
        || blank(properties.webBaseUrl())) {
      throw unavailable();
    }
  }

  private String webUrl(String path) {
    return properties.webBaseUrl().replaceAll("/+$", "") + path;
  }

  private void deliver(String email, String subject, String text) {
    SimpleMailMessage message = new SimpleMailMessage();
    message.setFrom(properties.from());
    message.setTo(email);
    message.setSubject(subject);
    message.setText(text);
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
