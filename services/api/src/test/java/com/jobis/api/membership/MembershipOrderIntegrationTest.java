package com.jobis.api.membership;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.membership.toss.TossPayment;
import com.jobis.api.membership.toss.TossPaymentsClient;
import com.jobis.api.membership.toss.TossPaymentsException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * PLUS 이용권 테스트 결제 (S15P31B103-342, ADR-0149). 토스 클라이언트는 목으로 바꿔 실제 토스를 호출하지 않는다. 키는 합성
 * 값이다.
 */
@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:membership-order;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:membership-test-schema.sql",
      "jobis.toss-payments.secret-key=test_gsk_synthetic_secret",
      "jobis.toss-payments.client-key=test_gck_synthetic_client"
    })
@AutoConfigureMockMvc
class MembershipOrderIntegrationTest {
  private static final Instant BASE = Instant.parse("2026-11-10T03:00:00Z");
  private static final String PAYMENT_KEY = "tgen_synthetic_payment";

  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired MutableClock clock;
  @MockitoBean TossPaymentsClient toss;

  static class MutableClock extends Clock {
    volatile Instant now = BASE;

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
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
    jdbc.update("DELETE FROM member_membership");
    jdbc.update("DELETE FROM membership_order");
    jdbc.update("DELETE FROM ai_usage");
    jdbc.update("DELETE FROM experience_skill");
    jdbc.update("DELETE FROM experience");
    jdbc.update("DELETE FROM app_member");
    for (long id : new long[] {1, 2}) {
      jdbc.update(
          """
          INSERT INTO app_member
          (id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
          VALUES (?, ?, ?, 'USER', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
                  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          """,
          id,
          id + "@example.test",
          "합성회원" + id);
    }
    reset(toss);
  }

  @Test
  void plansArePublicAndComeFromSettings() throws Exception {
    mvc.perform(get("/api/v1/membership/plans"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.testPayment").value(true))
        .andExpect(jsonPath("$.paymentAvailable").value(true))
        .andExpect(jsonPath("$.plans[0].plan").value("FREE"))
        .andExpect(jsonPath("$.plans[0].price").value(0))
        .andExpect(jsonPath("$.plans[0].dailyLimits.DRAFT").value(3))
        .andExpect(jsonPath("$.plans[1].plan").value("PLUS"))
        .andExpect(jsonPath("$.plans[1].price").value(4900))
        .andExpect(jsonPath("$.plans[1].periodDays").value(30))
        .andExpect(jsonPath("$.plans[1].dailyLimits.REVISION").value(50));
  }

  @Test
  void orderUsesServerPriceAndGivesWidgetValues() throws Exception {
    mvc.perform(
            post("/api/v1/membership/orders")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"plan\":\"PLUS\",\"amount\":10}"))
        .andExpect(status().isCreated())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.orderName").value("Jobis PLUS 30일 이용권"))
        .andExpect(jsonPath("$.amount").value(4900))
        .andExpect(jsonPath("$.testPayment").value(true))
        .andExpect(jsonPath("$.customerKey").value("ANONYMOUS"))
        .andExpect(jsonPath("$.clientKey").value("test_gck_synthetic_client"));

    assertThat(
            jdbc.queryForMap(
                "SELECT status, amount, period_days, test_payment FROM membership_order WHERE member_id=1"))
        .containsEntry("status", "READY")
        .containsEntry("amount", 4900)
        .containsEntry("test_payment", true);
  }

  @Test
  void orderRejectsUnsupportedPlanAndAnonymousMember() throws Exception {
    mvc.perform(
            post("/api/v1/membership/orders")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"plan\":\"FREE\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_PLAN_INVALID"));
    mvc.perform(
            post("/api/v1/membership/orders")
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"plan\":\"PLUS\"}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void confirmedPaymentGivesPlusForThirtyDays() throws Exception {
    String orderId = createOrder(1);
    when(toss.confirm(eq(PAYMENT_KEY), eq(orderId), eq(4900L), anyString()))
        .thenReturn(done(orderId));

    confirm(1, orderId, PAYMENT_KEY, 4900)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.order.status").value("PAID"))
        .andExpect(jsonPath("$.order.testPayment").value(true))
        .andExpect(jsonPath("$.order.method").value("간편결제"))
        .andExpect(jsonPath("$.membership.plan").value("PLUS"))
        .andExpect(
            jsonPath("$.membership.plusEndsAt").value(BASE.plus(Duration.ofDays(30)).toString()));

    mvc.perform(get("/api/v1/membership").with(owner(1)))
        .andExpect(jsonPath("$.plan").value("PLUS"))
        .andExpect(jsonPath("$.currentPeriod.source").value("PAYMENT"));
    assertThat(periods(1)).isEqualTo(1);
  }

  @Test
  void changedAmountIsRejectedWithoutCallingToss() throws Exception {
    String orderId = createOrder(1);

    confirm(1, orderId, PAYMENT_KEY, 100)
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("PAYMENT_AMOUNT_MISMATCH"));

    verify(toss, never()).confirm(anyString(), anyString(), anyLong(), anyString());
    assertThat(orderStatus(orderId)).isEqualTo("READY");
    assertThat(periods(1)).isZero();
  }

  @Test
  void otherMembersOrderIsNotFound() throws Exception {
    String orderId = createOrder(1);

    confirm(2, orderId, PAYMENT_KEY, 4900)
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_ORDER_NOT_FOUND"));
    confirm(2, "not-a-uuid", PAYMENT_KEY, 4900).andExpect(status().isNotFound());

    verify(toss, never()).confirm(anyString(), anyString(), anyLong(), anyString());
  }

  @Test
  void confirmingSameOrderAgainDoesNotExtendPeriod() throws Exception {
    String orderId = createOrder(1);
    when(toss.confirm(eq(PAYMENT_KEY), eq(orderId), eq(4900L), anyString()))
        .thenReturn(done(orderId));
    confirm(1, orderId, PAYMENT_KEY, 4900).andExpect(status().isOk());

    clock.now = BASE.plus(Duration.ofMinutes(5));
    confirm(1, orderId, PAYMENT_KEY, 4900)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.order.status").value("PAID"))
        .andExpect(
            jsonPath("$.membership.plusEndsAt").value(BASE.plus(Duration.ofDays(30)).toString()));
    confirm(1, orderId, "tgen_other_payment", 4900)
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_ORDER_NOT_READY"));

    verify(toss, times(1)).confirm(anyString(), anyString(), anyLong(), anyString());
    assertThat(periods(1)).isEqualTo(1);
  }

  @Test
  void sameOrderAndPaymentKeyAlwaysUseSameIdempotencyKey() {
    assertThat(MembershipOrderService.idempotencyKey("a", "b"))
        .isEqualTo(MembershipOrderService.idempotencyKey("a", "b"))
        .isNotEqualTo(MembershipOrderService.idempotencyKey("a", "c"))
        .hasSize(36);
  }

  @Test
  void rejectionMarksOrderFailedAndKeepsFree() throws Exception {
    String orderId = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(
            new TossPaymentsException.Rejected("REJECT_CARD_COMPANY", "결제 승인이 거절되었습니다."));

    confirm(1, orderId, PAYMENT_KEY, 4900)
        .andExpect(status().isPaymentRequired())
        .andExpect(jsonPath("$.code").value("PAYMENT_REJECTED"))
        .andExpect(jsonPath("$.details.code").value("REJECT_CARD_COMPANY"));

    assertThat(orderStatus(orderId)).isEqualTo("FAILED");
    mvc.perform(get("/api/v1/membership").with(owner(1))).andExpect(jsonPath("$.plan").value("FREE"));
    confirm(1, orderId, PAYMENT_KEY, 4900).andExpect(status().isConflict());
  }

  @Test
  void unknownResultIsCheckedByLookup() throws Exception {
    String orderId = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(new TossPaymentsException.Unknown("NETWORK_ERROR", "응답 없음"));
    when(toss.lookup(PAYMENT_KEY)).thenReturn(done(orderId));

    confirm(1, orderId, PAYMENT_KEY, 4900)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.order.status").value("PAID"));
    assertThat(periods(1)).isEqualTo(1);
  }

  @Test
  void unknownResultKeepsReadyUntilLookupSucceeds() throws Exception {
    String orderId = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(new TossPaymentsException.Unknown("NETWORK_ERROR", "응답 없음"))
        .thenThrow(new TossPaymentsException.Unknown("ALREADY_PROCESSED_PAYMENT", "이미 처리됨"));
    when(toss.lookup(PAYMENT_KEY))
        .thenThrow(new TossPaymentsException.Unknown("NETWORK_ERROR", "응답 없음"))
        .thenReturn(done(orderId));

    confirm(1, orderId, PAYMENT_KEY, 4900)
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.code").value("PAYMENT_UNAVAILABLE"));
    assertThat(orderStatus(orderId)).isEqualTo("READY");

    confirm(1, orderId, PAYMENT_KEY, 4900).andExpect(status().isOk());
    assertThat(orderStatus(orderId)).isEqualTo("PAID");
    assertThat(periods(1)).isEqualTo(1);
  }

  @Test
  void abortedPaymentFoundByLookupFailsOrder() throws Exception {
    String orderId = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(new TossPaymentsException.Unknown("FAILED_INTERNAL_SYSTEM_PROCESSING", "오류"));
    when(toss.lookup(PAYMENT_KEY))
        .thenReturn(
            new TossPayment(PAYMENT_KEY, orderId, "ABORTED", 4900, null, null, "PAY_FAIL", "실패"));

    confirm(1, orderId, PAYMENT_KEY, 4900)
        .andExpect(status().isPaymentRequired())
        .andExpect(jsonPath("$.details.code").value("PAY_FAIL"));
    assertThat(orderStatus(orderId)).isEqualTo("FAILED");
  }

  @Test
  void paymentOfAnotherOrderIsNotApplied() throws Exception {
    String orderId = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString()))
        .thenReturn(done("00000000-0000-4000-8000-000000000000"));

    confirm(1, orderId, PAYMENT_KEY, 4900).andExpect(status().isServiceUnavailable());
    assertThat(orderStatus(orderId)).isEqualTo("READY");
    assertThat(periods(1)).isZero();
  }

  @Test
  void paymentWhilePlusIsAppendedAfterCurrentEnd() throws Exception {
    Instant currentEnd = BASE.plus(Duration.ofDays(10));
    jdbc.update(
        """
        INSERT INTO member_membership(member_id,plan,source,starts_at,ends_at,created_at)
        VALUES (1, 'PLUS', 'ADMIN', ?, ?, ?)
        """,
        Timestamp.from(BASE.minus(Duration.ofDays(20))),
        Timestamp.from(currentEnd),
        Timestamp.from(BASE));
    String orderId = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString())).thenReturn(done(orderId));

    confirm(1, orderId, PAYMENT_KEY, 4900)
        .andExpect(
            jsonPath("$.membership.plusEndsAt")
                .value(currentEnd.plus(Duration.ofDays(30)).toString()));
    assertThat(
            jdbc.queryForObject(
                    "SELECT starts_at FROM member_membership WHERE order_id=?",
                    Timestamp.class,
                    orderId)
                .toInstant())
        .isEqualTo(currentEnd);
  }

  @Test
  void failRecordsOnlyReadyOrdersAndKeepsGrade() throws Exception {
    String orderId = createOrder(1);

    fail(1, orderId)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.order.status").value("FAILED"));
    assertThat(
            jdbc.queryForObject(
                "SELECT failure_code FROM membership_order WHERE id=?", String.class, orderId))
        .isEqualTo("PAY_PROCESS_CANCELED");
    mvc.perform(get("/api/v1/membership").with(owner(1))).andExpect(jsonPath("$.plan").value("FREE"));

    String paid = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString())).thenReturn(done(paid));
    confirm(1, paid, PAYMENT_KEY, 4900).andExpect(status().isOk());
    fail(1, paid).andExpect(jsonPath("$.order.status").value("PAID"));
    fail(2, paid).andExpect(status().isNotFound());
  }

  @Test
  void historyShowsOnlyOwnOrdersLatestFirst() throws Exception {
    String paid = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString())).thenReturn(done(paid));
    confirm(1, paid, PAYMENT_KEY, 4900).andExpect(status().isOk());
    clock.now = BASE.plus(Duration.ofMinutes(1));
    String waiting = createOrder(1);
    createOrder(2);

    mvc.perform(get("/api/v1/membership/orders").with(owner(1)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].orderId").value(waiting))
        .andExpect(jsonPath("$.items[0].status").value("READY"))
        .andExpect(jsonPath("$.items[0].refundable").value(false))
        .andExpect(jsonPath("$.items[1].orderId").value(paid))
        .andExpect(jsonPath("$.items[1].status").value("PAID"))
        .andExpect(jsonPath("$.items[1].testPayment").value(true))
        .andExpect(jsonPath("$.items[1].refundable").value(true))
        .andExpect(jsonPath("$.hasNext").value(false));
    mvc.perform(get("/api/v1/membership/orders?page=0&size=1").with(owner(1)))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.hasNext").value(true));
    mvc.perform(get("/api/v1/membership/orders?size=51").with(owner(1)))
        .andExpect(status().isBadRequest());
  }

  @Test
  void refundableTurnsOffAfterAiUseOrSevenDays() throws Exception {
    String paid = createOrder(1);
    when(toss.confirm(anyString(), anyString(), anyLong(), anyString())).thenReturn(done(paid));
    confirm(1, paid, PAYMENT_KEY, 4900).andExpect(status().isOk());

    jdbc.update("UPDATE member_membership SET ai_request_count=1 WHERE order_id=?", paid);
    mvc.perform(get("/api/v1/membership/orders").with(owner(1)))
        .andExpect(jsonPath("$.items[0].refundable").value(false));

    jdbc.update("UPDATE member_membership SET ai_request_count=0 WHERE order_id=?", paid);
    // 승인 시각(BASE+1초)부터 7일이 지나면 환불 기간이 끝난다.
    clock.now = BASE.plus(Duration.ofDays(7)).plusSeconds(1);
    mvc.perform(get("/api/v1/membership/orders").with(owner(1)))
        .andExpect(jsonPath("$.items[0].refundable").value(false));
  }

  private String createOrder(long memberId) throws Exception {
    var result =
        mvc.perform(
                post("/api/v1/membership/orders")
                    .with(owner(memberId))
                    .with(csrf())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"plan\":\"PLUS\"}"))
            .andExpect(status().isCreated())
            .andReturn();
    return JsonPath.read(result.getResponse().getContentAsString(), "$.orderId");
  }

  private ResultActions confirm(long memberId, String orderId, String paymentKey, long amount)
      throws Exception {
    return mvc.perform(
        post("/api/v1/membership/orders/" + orderId + "/confirm")
            .with(owner(memberId))
            .with(csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                "{\"paymentKey\":\"%s\",\"amount\":%d}".formatted(paymentKey, amount)));
  }

  private ResultActions fail(long memberId, String orderId) throws Exception {
    return mvc.perform(
        post("/api/v1/membership/orders/" + orderId + "/fail")
            .with(owner(memberId))
            .with(csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                "{\"code\":\"PAY_PROCESS_CANCELED\",\"message\":\"사용자에 의해 결제가 취소되었습니다.\"}"));
  }

  private TossPayment done(String orderId) {
    return new TossPayment(
        PAYMENT_KEY, orderId, "DONE", 4900, "간편결제", clock.now.plusSeconds(1), null, null);
  }

  private String orderStatus(String orderId) {
    return jdbc.queryForObject(
        "SELECT status FROM membership_order WHERE id=?", String.class, orderId);
  }

  private int periods(long memberId) {
    return jdbc.queryForObject(
        "SELECT COUNT(*) FROM member_membership WHERE member_id=?", Integer.class, memberId);
  }

  private static RequestPostProcessor owner(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.test", "합성회원" + id, "USER"),
            null,
            List.of()));
  }
}
