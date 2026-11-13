package com.jobis.api.auth.web;

import com.jobis.api.auth.config.AuthProperties;
import java.time.Duration;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

/** 일반 로그인과 관리자 로그인이 같은 세션 쿠키 규칙을 쓰도록 한곳에서 만든다. */
@Component
public class SessionCookies {

  private final AuthProperties properties;

  public SessionCookies(AuthProperties properties) {
    this.properties = properties;
  }

  public ResponseCookie issue(String token) {
    return build(token, properties.sessionDuration());
  }

  public ResponseCookie clear() {
    return build("", Duration.ZERO);
  }

  /** 실제 로그인·로그아웃 경계에서만 제거하고 다음 CSRF 조회가 새 토큰을 발급한다. */
  public ResponseCookie clearCsrf() {
    return ResponseCookie.from(properties.csrfCookieName(), "")
        .httpOnly(true).secure(properties.cookieSecure()).sameSite(properties.cookieSameSite())
        .path("/").maxAge(Duration.ZERO).build();
  }

  private ResponseCookie build(String token, Duration maxAge) {
    return ResponseCookie.from(properties.sessionCookieName(), token)
        .httpOnly(true)
        .secure(properties.cookieSecure())
        .sameSite(properties.cookieSameSite())
        .path("/")
        .maxAge(maxAge)
        .build();
  }
}
