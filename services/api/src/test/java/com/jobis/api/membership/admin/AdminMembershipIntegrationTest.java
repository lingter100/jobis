package com.jobis.api.membership.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.web.AuthenticatedMember;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** 관리자 멤버십 부여·회수와 AI 사용량 조회 (S15P31B103-343, ADR-0149 결정 8). 회원·관리자는 합성 값이다. */
@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:admin-membership;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:membership-test-schema.sql,classpath:admin-test-schema.sql"
    })
@AutoConfigureMockMvc
class AdminMembershipIntegrationTest {
  /** 2026-11-10 12:00 KST */
  private static final Instant BASE = Instant.parse("2026-11-10T03:00:00Z");
  private static final long MEMBER = 1;
  private static final long OTHER = 2;
  private static final long WITHDRAWN = 3;
  private static final long OPERATOR = 90;
  private static final long SUPER = 91;

  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired MutableClock clock;

  static class MutableClock extends Clock {
    volatile Instant now = BASE;

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return Clock.fixed(now, zone);
    }

    @Override
    public Instant instant() {
      return now;
    }
  }

  @TestConfiguration
  static class Config {
    @Bean
    @Primary
    MutableClock testClock() {
      return new MutableClock();
    }
  }

  @BeforeEach
  void setup() {
    clock.now = BASE;
    for (String table :
        List.of(
            "admin_privacy_access_log",
            "admin_audit_log",
            "member_membership",
            "membership_order",
            "ai_usage",
            "experience_skill",
            "experience",
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
    insertMember(MEMBER, "user1@example.com", "합성회원", "USER", "ACTIVE");
    insertMember(OTHER, "second@example.com", "둘째회원", "USER", "ACTIVE");
    insertMember(WITHDRAWN, "gone@example.com", "탈퇴회원", "USER", "WITHDRAWN");
    insertMember(OPERATOR, "operator@jobis.test", "운영자", "ADMIN", "ACTIVE");
    insertMember(SUPER, "super@jobis.test", "최고관리자", "ADMIN", "ACTIVE");
  }

  @Test
  void operatorGrantMakesPlusImmediatelyAndRecordsAudit() throws Exception {
    grant(OPERATOR, MEMBER, 30, "이벤트 당첨")
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.source").value("ADMIN"))
        .andExpect(jsonPath("$.orderId").doesNotExist())
        .andExpect(jsonPath("$.startsAt").value(BASE.toString()))
        .andExpect(jsonPath("$.endsAt").value(BASE.plus(Duration.ofDays(30)).toString()))
        .andExpect(jsonPath("$.state").value("ACTIVE"));

    mvc.perform(get("/api/v1/membership").with(user(MEMBER)))
        .andExpect(jsonPath("$.plan").value("PLUS"))
        .andExpect(jsonPath("$.currentPeriod.source").value("ADMIN"))
        .andExpect(jsonPath("$.usage[0].limit").value(30))
        .andExpect(jsonPath("$.usage[1].limit").value(50));

    Map<String, Object> log = jdbc.queryForMap("SELECT * FROM admin_audit_log");
    assertThat(log)
        .containsEntry("actor_member_id", OPERATOR)
        .containsEntry("action", "MEMBERSHIP_GRANT")
        .containsEntry("target_type", "MEMBER")
        .containsEntry("target_id", "1")
        .containsEntry("reason", "이벤트 당첨");
    assertThat((String) log.get("detail_json")).contains("\"days\":30", "\"periodId\"");
  }

  @Test
  void superAdminGrantIsAppendedAfterCurrentEnd() throws Exception {
    Instant currentEnd = BASE.plus(Duration.ofDays(10));
    insertPeriod(MEMBER, "ADMIN", null, BASE.minus(Duration.ofDays(5)), currentEnd);

    grant(SUPER, MEMBER, 5, "보상")
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.startsAt").value(currentEnd.toString()))
        .andExpect(jsonPath("$.state").value("SCHEDULED"));
    mvc.perform(get("/api/v1/membership").with(user(MEMBER)))
        .andExpect(jsonPath("$.plusEndsAt").value(currentEnd.plus(Duration.ofDays(5)).toString()));
  }

  @Test
  void grantRejectsAdminWithdrawnUnknownAndInvalidInput() throws Exception {
    grant(OPERATOR, WITHDRAWN, 30, "사유")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_GRANT_NOT_ALLOWED"));
    grant(OPERATOR, SUPER, 30, "사유")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_GRANT_NOT_ALLOWED"));
    grant(OPERATOR, 999, 30, "사유")
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("MEMBER_NOT_FOUND"));
    grant(OPERATOR, MEMBER, 0, "사유").andExpect(status().isBadRequest());
    grant(OPERATOR, MEMBER, 366, "사유").andExpect(status().isBadRequest());
    grant(OPERATOR, MEMBER, 30, "  ").andExpect(status().isBadRequest());

    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM member_membership", Integer.class)).isZero();
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM admin_audit_log", Integer.class)).isZero();
  }

  @Test
  void revokeTakesBackAdminGrantOnceAndRecordsAudit() throws Exception {
    long periodId = grantedId(grant(OPERATOR, MEMBER, 30, "이벤트 당첨"));
    clock.now = BASE.plus(Duration.ofDays(1));

    revoke(SUPER, MEMBER, periodId, "중복 지급")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.state").value("REVOKED"))
        .andExpect(jsonPath("$.revokeReason").value("ADMIN_REVOKE"));
    mvc.perform(get("/api/v1/membership").with(user(MEMBER)))
        .andExpect(jsonPath("$.plan").value("FREE"));
    assertThat(
            jdbc.queryForObject(
                "SELECT reason FROM admin_audit_log WHERE action='MEMBERSHIP_REVOKE'",
                String.class))
        .isEqualTo("중복 지급");

    revoke(OPERATOR, MEMBER, periodId, "다시")
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_PERIOD_REVOKED"));
    revoke(OPERATOR, OTHER, periodId, "다른 회원")
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_PERIOD_NOT_FOUND"));
    revoke(OPERATOR, MEMBER, periodId, " ").andExpect(status().isBadRequest());
  }

  @Test
  void revokingGrantPullsLaterPaidPeriodForwardWithoutGap() throws Exception {
    // 관리자 30일 부여 뒤에 결제 30일이 이어 붙은 상태에서 부여분을 회수한다.
    long granted = grantedId(grant(OPERATOR, MEMBER, 30, "이벤트 당첨"));
    String orderId = "3f0c2a8e-6b5d-4c1e-9a7f-1d2e3b4c5a6f";
    insertPaidOrder(MEMBER, orderId);
    long paid =
        insertPeriod(
            MEMBER,
            "PAYMENT",
            orderId,
            BASE.plus(Duration.ofDays(30)),
            BASE.plus(Duration.ofDays(60)));
    clock.now = BASE.plus(Duration.ofDays(10));

    revoke(OPERATOR, MEMBER, granted, "잘못 부여").andExpect(status().isOk());

    Map<String, Object> moved =
        jdbc.queryForMap("SELECT starts_at, ends_at FROM member_membership WHERE id=?", paid);
    assertThat(((Timestamp) moved.get("starts_at")).toInstant()).isEqualTo(clock.now);
    assertThat(((Timestamp) moved.get("ends_at")).toInstant())
        .isEqualTo(clock.now.plus(Duration.ofDays(30)));
    mvc.perform(get("/api/v1/membership").with(user(MEMBER)))
        .andExpect(jsonPath("$.plan").value("PLUS"))
        .andExpect(jsonPath("$.currentPeriod.source").value("PAYMENT"))
        .andExpect(jsonPath("$.plusEndsAt").value(clock.now.plus(Duration.ofDays(30)).toString()));
    assertThat(
            jdbc.queryForObject(
                "SELECT detail_json FROM admin_audit_log WHERE action='MEMBERSHIP_REVOKE'",
                String.class))
        .contains("\"pulledForward\":1");
  }

  @Test
  void revokingScheduledGrantKeepsCurrentAndPullsNextOnes() throws Exception {
    // 지금 적용 중인 A 뒤에 B(시작 전)·C(시작 전)가 이어져 있을 때 B를 회수하면 C가 A 끝으로 당겨진다.
    long first = grantedId(grant(OPERATOR, MEMBER, 10, "첫 부여"));
    long second = grantedId(grant(OPERATOR, MEMBER, 20, "둘째 부여"));
    long third = grantedId(grant(OPERATOR, MEMBER, 5, "셋째 부여"));
    clock.now = BASE.plus(Duration.ofDays(1));

    revoke(SUPER, MEMBER, second, "중복 지급").andExpect(status().isOk());

    Map<String, Object> a =
        jdbc.queryForMap("SELECT starts_at, ends_at FROM member_membership WHERE id=?", first);
    Map<String, Object> c =
        jdbc.queryForMap("SELECT starts_at, ends_at FROM member_membership WHERE id=?", third);
    assertThat(((Timestamp) a.get("starts_at")).toInstant()).isEqualTo(BASE);
    assertThat(((Timestamp) c.get("starts_at")).toInstant()).isEqualTo(BASE.plus(Duration.ofDays(10)));
    assertThat(((Timestamp) c.get("ends_at")).toInstant()).isEqualTo(BASE.plus(Duration.ofDays(15)));
    mvc.perform(get("/api/v1/membership").with(user(MEMBER)))
        .andExpect(jsonPath("$.plusEndsAt").value(BASE.plus(Duration.ofDays(15)).toString()));
  }

  @Test
  void paidAndEndedPeriodsCannotBeRevoked() throws Exception {
    String orderId = "3f0c2a8e-6b5d-4c1e-9a7f-1d2e3b4c5a6f";
    insertPaidOrder(MEMBER, orderId);
    long paid = insertPeriod(MEMBER, "PAYMENT", orderId, BASE, BASE.plus(Duration.ofDays(30)));
    long ended =
        insertPeriod(
            MEMBER, "ADMIN", null, BASE.minus(Duration.ofDays(40)), BASE.minus(Duration.ofDays(10)));

    revoke(OPERATOR, MEMBER, paid, "회수 시도")
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_PAYMENT_PERIOD"));
    revoke(OPERATOR, MEMBER, ended, "회수 시도")
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_PERIOD_ENDED"));
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM member_membership WHERE revoked_at IS NOT NULL", Integer.class))
        .isZero();
  }

  @Test
  void detailShowsPlanPeriodsAndTestPaymentOrders() throws Exception {
    String orderId = "3f0c2a8e-6b5d-4c1e-9a7f-1d2e3b4c5a6f";
    insertPaidOrder(MEMBER, orderId);
    insertPeriod(MEMBER, "PAYMENT", orderId, BASE, BASE.plus(Duration.ofDays(30)));
    grant(OPERATOR, MEMBER, 10, "보상").andExpect(status().isCreated());

    mvc.perform(get("/api/v1/admin/members/" + MEMBER + "/membership").with(admin(OPERATOR, false)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.plan").value("PLUS"))
        .andExpect(jsonPath("$.plusEndsAt").value(BASE.plus(Duration.ofDays(40)).toString()))
        .andExpect(jsonPath("$.periods.length()").value(2))
        .andExpect(jsonPath("$.periods[0].source").value("ADMIN"))
        .andExpect(jsonPath("$.periods[0].state").value("SCHEDULED"))
        .andExpect(jsonPath("$.periods[1].source").value("PAYMENT"))
        .andExpect(jsonPath("$.periods[1].orderId").value(orderId))
        .andExpect(jsonPath("$.periods[1].state").value("ACTIVE"))
        .andExpect(jsonPath("$.orders.length()").value(1))
        .andExpect(jsonPath("$.orders[0].status").value("PAID"))
        .andExpect(jsonPath("$.orders[0].testPayment").value(true));
    mvc.perform(get("/api/v1/admin/members/999/membership").with(admin(OPERATOR, false)))
        .andExpect(status().isNotFound());
  }

  @Test
  void onlyAdminsCanUseAdminMembershipApi() throws Exception {
    mvc.perform(get("/api/v1/admin/members/" + MEMBER + "/membership").with(user(OTHER)))
        .andExpect(status().isForbidden());
    mvc.perform(
            post("/api/v1/admin/members/" + MEMBER + "/membership/grants")
                .with(user(MEMBER))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"days\":30,\"reason\":\"셀프 부여\"}"))
        .andExpect(status().isForbidden());
    mvc.perform(get("/api/v1/admin/ai-usage")).andExpect(status().isUnauthorized());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM member_membership", Integer.class)).isZero();
  }

  @Test
  void aiUsageListsMaskedMembersWithoutZeroRowsAndRecordsAccess() throws Exception {
    LocalDate today = LocalDate.of(2026, 11, 10);
    insertUsage(MEMBER, today, "DRAFT", 3);
    insertUsage(MEMBER, today, "REVISION", 0);
    insertUsage(OTHER, today.minusDays(1), "REVISION", 5);
    insertUsage(OTHER, today.minusDays(10), "DRAFT", 9);

    mvc.perform(get("/api/v1/admin/ai-usage").with(admin(OPERATOR, false)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.from").value("2026-11-04"))
        .andExpect(jsonPath("$.to").value("2026-11-10"))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].memberId").value(MEMBER))
        .andExpect(jsonPath("$.items[0].maskedEmail").value("us**@example.com"))
        .andExpect(jsonPath("$.items[0].nickname").value("합성회원"))
        .andExpect(jsonPath("$.items[0].usageDate").value("2026-11-10"))
        .andExpect(jsonPath("$.items[0].taskType").value("DRAFT"))
        .andExpect(jsonPath("$.items[0].requestCount").value(3))
        .andExpect(jsonPath("$.items[1].maskedEmail").value("se**@example.com"))
        .andExpect(jsonPath("$.items[0].email").doesNotExist());

    mvc.perform(
            get("/api/v1/admin/ai-usage")
                .param("from", "2026-10-31")
                .param("to", "2026-11-10")
                .param("query", "SECOND")
                .param("taskType", "DRAFT")
                .with(admin(SUPER, true)))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].requestCount").value(9));
    mvc.perform(
            get("/api/v1/admin/ai-usage")
                .param("from", "2026-10-01")
                .param("to", "2026-11-10")
                .with(admin(OPERATOR, false)))
        .andExpect(status().isBadRequest());
    mvc.perform(
            get("/api/v1/admin/ai-usage")
                .param("from", "2026-11-10")
                .param("to", "2026-11-01")
                .with(admin(OPERATOR, false)))
        .andExpect(status().isBadRequest());

    List<Map<String, Object>> logs =
        jdbc.queryForList("SELECT * FROM admin_privacy_access_log ORDER BY id");
    assertThat(logs).hasSize(2);
    assertThat(logs.get(0))
        .containsEntry("admin_member_id", OPERATOR)
        .containsEntry("action", "MEMBER_LIST");
    assertThat((String) logs.get(0).get("detail_json"))
        .contains("\"screen\":\"AI_USAGE\"", "\"memberIds\":[1,2]")
        .doesNotContain("@example.com");
  }

  private ResultActions grant(long adminId, long memberId, int days, String reason)
      throws Exception {
    return mvc.perform(
        post("/api/v1/admin/members/" + memberId + "/membership/grants")
            .with(admin(adminId, adminId == SUPER))
            .with(csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"days\":%d,\"reason\":\"%s\"}".formatted(days, reason)));
  }

  private ResultActions revoke(long adminId, long memberId, long periodId, String reason)
      throws Exception {
    return mvc.perform(
        post("/api/v1/admin/members/" + memberId + "/membership/grants/" + periodId + "/revoke")
            .with(admin(adminId, adminId == SUPER))
            .with(csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"reason\":\"%s\"}".formatted(reason)));
  }

  private static long grantedId(ResultActions result) throws Exception {
    Number id = JsonPath.read(result.andReturn().getResponse().getContentAsString(), "$.id");
    return id.longValue();
  }

  private void insertMember(long id, String email, String nickname, String role, String status) {
    jdbc.update(
        """
        INSERT INTO app_member
        (id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        """,
        id,
        email,
        nickname,
        role,
        status);
  }

  private long insertPeriod(
      long memberId, String source, String orderId, Instant startsAt, Instant endsAt) {
    jdbc.update(
        """
        INSERT INTO member_membership(member_id,plan,source,order_id,starts_at,ends_at,created_at)
        VALUES (?, 'PLUS', ?, ?, ?, ?, ?)
        """,
        memberId,
        source,
        orderId,
        Timestamp.from(startsAt),
        Timestamp.from(endsAt),
        Timestamp.from(clock.now));
    return jdbc.queryForObject("SELECT MAX(id) FROM member_membership", Long.class);
  }

  private void insertPaidOrder(long memberId, String orderId) {
    jdbc.update(
        """
        INSERT INTO membership_order
        (id,member_id,plan,period_days,order_name,amount,test_payment,status,payment_key,method,
         approved_at,created_at,updated_at)
        VALUES (?, ?, 'PLUS', 30, 'Jobis PLUS 30일 이용권', 4900, TRUE, 'PAID', 'tgen_synthetic',
                '간편결제', ?, ?, ?)
        """,
        orderId,
        memberId,
        Timestamp.from(BASE),
        Timestamp.from(BASE),
        Timestamp.from(BASE));
  }

  private void insertUsage(long memberId, LocalDate date, String task, int count) {
    jdbc.update(
        """
        INSERT INTO ai_usage(member_id,usage_date,task_type,request_count,created_at,updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        """,
        memberId,
        Date.valueOf(date),
        task,
        count);
  }

  private static RequestPostProcessor user(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.test", "합성회원" + id, "USER"),
            null,
            List.of()));
  }

  private static RequestPostProcessor admin(long id, boolean superAdmin) {
    var authorities =
        superAdmin
            ? List.of(
                new SimpleGrantedAuthority("ROLE_ADMIN"),
                new SimpleGrantedAuthority("ROLE_SUPER_ADMIN"))
            : List.of(new SimpleGrantedAuthority("ROLE_ADMIN"));
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(
                id, "admin" + id + "@jobis.test", "관리자" + id, "ADMIN", false,
                superAdmin ? "SUPER" : "OPERATOR"),
            null,
            authorities));
  }
}
