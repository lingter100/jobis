package com.jobis.api.admin.me;

import com.jobis.api.admin.account.AdminLevel;
import java.time.Instant;

/** 관리자 내 계정 응답. */
public final class AdminMeViews {

  private AdminMeViews() {}

  /** 내 정보. 비밀번호·세션 정보는 담지 않는다. */
  public record AdminMe(
      Long id,
      String email,
      String nickname,
      AdminLevel level,
      String realName,
      String department,
      String workPhone,
      Instant createdAt) {}

  /**
   * 로그인 기록 한 건.
   *
   * @param browser 로그인할 때 받은 브라우저 정보(User-Agent). 없으면 null
   * @param status ACTIVE(사용 중) | LOGGED_OUT(로그아웃·폐기) | EXPIRED(만료)
   */
  public record AdminLogin(Instant loggedInAt, String browser, String status) {

    static AdminLogin from(AdminLoginRecord record, Instant now) {
      String status;
      if (record.revokedAt() != null) {
        status = "LOGGED_OUT";
      } else if (!record.expiresAt().isAfter(now)) {
        status = "EXPIRED";
      } else {
        status = "ACTIVE";
      }
      return new AdminLogin(record.loggedInAt(), record.browserLabel(), status);
    }
  }
}
