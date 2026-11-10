package com.jobis.api.membership;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.coverletterai.CoverLetterAiGateway;
import com.jobis.api.coverletterai.CoverLetterAiResult;
import com.jobis.api.coverletterai.CoverLetterAiTestErrors;
import com.jobis.api.membership.toss.TossPayment;
import com.jobis.api.membership.toss.TossPaymentsClient;
import com.jobis.api.membership.toss.TossPaymentsException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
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
 * 이용권 환불 (S15P31B103-344, ADR-0149 결정 7). 토스 클라이언트와 AI 게이트웨이는 목으로 바꿔 실제로 호출하지 않는다. AI 요청 수를
 * 세야 하므로 이 테스트만 하루 한도를 켠다. 키는 합성 값이다.
 */
@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:membership-refund;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:membership-test-schema.sql",
      "jobis.toss-payments.secret-key=test_gsk_synthetic_secret",
      "jobis.toss-payments.client-key=test_gck_synthetic_client",
      "jobis.membership.ai-daily-limit-enabled=true"
    })
@AutoConfigureMockMvc
class MembershipRefundIntegrationTest {
  /** 테스트마다 하루씩 미뤄 기존 1분 5건 제한의 메모리 상태가 다음 테스트로 넘어가지 않게 한다. */
  private static final Instant BASE = Instant.parse("2026-11-10T03:00:00Z");
  /** maxLength 700 문항의 최소(630)·목표(679) 분량 검증을 통과하는 합성 답변 (c886542b 자소서 목표 분량 검증). */
  private static final String ANSWER = "가".repeat(679);
  private static int testIndex = 0;

  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired MutableClock clock;
  @Autowired MembershipOrderService orders;
  @MockitoBean TossPaymentsClient toss;
  @MockitoBean CoverLetterAiGateway gateway;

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
    clock.now = BASE.plus(Duration.ofDays(testIndex++));
    for (String table :
        List.of(
            "member_membership",
            "membership_order",
            "ai_usage",
            "experience_skill",
            "experience",
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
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
    reset(toss, gateway);
    when(gateway.generate(any(), anyString())).thenReturn(validResult());
  }

  @Test
  void unusedPassIsFullyRefundedAndMemberReturnsToFree() throws Exception {
    String orderId = paidOrder(1);
    when(toss.cancel(eq(key(orderId)), anyString(), eq(4900L), anyString()))
        .thenReturn(canceled(orderId));

    cancel(1, orderId, null)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.order.status").value("CANCELED"))
        .andExpect(jsonPath("$.order.testPayment").value(true))
        .andExpect(jsonPath("$.order.canceledAt").isNotEmpty())
        .andExpect(jsonPath("$.order.refundable").value(false))
        .andExpect(jsonPath("$.membership.plan").value("FREE"));

    verify(toss).cancel(eq(key(orderId)), eq("회원 요청 환불"), eq(4900L), anyString());
    assertThat(
            jdbc.queryForObject(
                "SELECT revoke_reason FROM member_membership WHERE order_id=?", String.class, orderId))
        .isEqualTo("REFUND");
    mvc.perform(get("/api/v1/membership").with(owner(1)))
        .andExpect(jsonPath("$.plan").value("FREE"))
        .andExpect(jsonPath("$.usage[0].limit").value(3));
    mvc.perform(get("/api/v1/membership/orders").with(owner(1)))
        .andExpect(jsonPath("$.items[0].status").value("CANCELED"));

    // 같은 주문을 다시 요청하면 토스를 다시 부르지 않고 기존 결과를 준다.
    cancel(1, orderId, "다시").andExpect(status().isOk()).andExpect(jsonPath("$.order.status").value("CANCELED"));
    verify(toss, times(1)).cancel(anyString(), anyString(), anyLong(), anyString());
  }

  @Test
  void userReasonIsSentAndLimitedTo200Characters() throws Exception {
    String orderId = paidOrder(1);
    when(toss.cancel(anyString(), anyString(), anyLong(), anyString())).thenReturn(canceled(orderId));

    cancel(1, orderId, "가".repeat(201)).andExpect(status().isBadRequest());
    cancel(1, orderId, "단순 변심").andExpect(status().isOk());
    verify(toss).cancel(eq(key(orderId)), eq("단순 변심"), eq(4900L), anyString());
    assertThat(
            jdbc.queryForObject(
                "SELECT cancel_reason FROM membership_order WHERE id=?", String.class, orderId))
        .isEqualTo("단순 변심");
  }

  @Test
  void eachRefundConditionIsRejectedWithReason() throws Exception {
    String ready = createOrder(1);
    cancel(1, ready, null).andExpect(refused("NOT_PAID"));

    String used = paidOrder(1);
    jdbc.update("UPDATE member_membership SET ai_request_count=1 WHERE order_id=?", used);
    cancel(1, used, null).andExpect(refused("AI_USED"));
    jdbc.update("UPDATE member_membership SET ai_request_count=0 WHERE order_id=?", used);

    // 뒤에 이어 산 이용권이 있으면 앞 이용권은 환불할 수 없다.
    String later = paidOrder(1);
    cancel(1, used, null).andExpect(refused("LATER_PERIOD_EXISTS"));

    clock.now = clock.now.plus(Duration.ofDays(7)).plusSeconds(2);
    cancel(1, later, null).andExpect(refused("WINDOW_EXPIRED"));

    verify(toss, never()).cancel(anyString(), anyString(), anyLong(), anyString());
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM member_membership WHERE revoked_at IS NOT NULL", Integer.class))
        .isZero();
  }

  @Test
  void otherMembersOrderIsNotFound() throws Exception {
    String orderId = paidOrder(1);

    cancel(2, orderId, null)
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("MEMBERSHIP_ORDER_NOT_FOUND"));
    verify(toss, never()).cancel(anyString(), anyString(), anyLong(), anyString());
  }

  @Test
  void tossRejectionRestoresPlusAndExplainsReason() throws Exception {
    String orderId = paidOrder(1);
    when(toss.cancel(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(new TossPaymentsException.Rejected("NOT_CANCELABLE_PAYMENT", "취소 할 수 없는 결제 입니다."));

    cancel(1, orderId, null)
        .andExpect(refused("PAYMENT_NOT_CANCELABLE"))
        .andExpect(jsonPath("$.details.code").value("NOT_CANCELABLE_PAYMENT"));

    assertThat(orderStatus(orderId)).isEqualTo("PAID");
    mvc.perform(get("/api/v1/membership").with(owner(1))).andExpect(jsonPath("$.plan").value("PLUS"));
    mvc.perform(get("/api/v1/membership/orders").with(owner(1)))
        .andExpect(jsonPath("$.items[0].refundable").value(true))
        .andExpect(jsonPath("$.items[0].refundPending").value(false));
  }

  @Test
  void unknownResultIsCheckedByLookup() throws Exception {
    String orderId = paidOrder(1);
    when(toss.cancel(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(new TossPaymentsException.Unknown("NETWORK_ERROR", "응답 없음"));
    when(toss.lookup(key(orderId))).thenReturn(canceled(orderId));

    cancel(1, orderId, null).andExpect(status().isOk()).andExpect(jsonPath("$.order.status").value("CANCELED"));
  }

  @Test
  void unknownResultStaysPendingUntilConfirmedWithSameIdempotencyKey() throws Exception {
    String orderId = paidOrder(1);
    when(toss.cancel(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(new TossPaymentsException.Unknown("FAILED_REFUND_PROCESS", "일시 오류"))
        .thenReturn(canceled(orderId));
    when(toss.lookup(key(orderId))).thenThrow(new TossPaymentsException.Unknown("NETWORK_ERROR", "응답 없음"));

    cancel(1, orderId, null)
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.code").value("PAYMENT_UNAVAILABLE"));
    assertThat(orderStatus(orderId)).isEqualTo("PAID");
    mvc.perform(get("/api/v1/membership/orders").with(owner(1)))
        .andExpect(jsonPath("$.items[0].refundPending").value(true))
        .andExpect(jsonPath("$.items[0].refundable").value(false));
    // 처리 중에는 PLUS 기간을 먼저 회수해 두어 FREE로 보인다.
    mvc.perform(get("/api/v1/membership").with(owner(1))).andExpect(jsonPath("$.plan").value("FREE"));

    clock.now = clock.now.plusSeconds(30);
    cancel(1, orderId, null).andExpect(status().isOk()).andExpect(jsonPath("$.order.status").value("CANCELED"));

    ArgumentCaptor<String> keys = ArgumentCaptor.forClass(String.class);
    verify(toss, times(2)).cancel(anyString(), anyString(), anyLong(), keys.capture());
    assertThat(keys.getAllValues().get(0)).isEqualTo(keys.getAllValues().get(1));
  }

  @Test
  void lookupShowingNotCanceledRestoresPlusForRetry() throws Exception {
    String orderId = paidOrder(1);
    when(toss.cancel(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(new TossPaymentsException.Unknown("FAILED_INTERNAL_SYSTEM_PROCESSING", "오류"));
    when(toss.lookup(key(orderId))).thenReturn(done(orderId));

    cancel(1, orderId, null).andExpect(status().isServiceUnavailable());

    mvc.perform(get("/api/v1/membership").with(owner(1))).andExpect(jsonPath("$.plan").value("PLUS"));
    mvc.perform(get("/api/v1/membership/orders").with(owner(1)))
        .andExpect(jsonPath("$.items[0].refundPending").value(false))
        .andExpect(jsonPath("$.items[0].refundable").value(true));
  }

  @Test
  void aiRequestCountsFromItsStartSoRefundDuringRequestIsRejected() throws Exception {
    String orderId = paidOrder(1);
    String[] refusal = new String[1];
    when(gateway.generate(any(), anyString()))
        .thenAnswer(
            invocation -> {
              // AI 응답을 기다리는 도중 같은 회원이 환불을 요청한다.
              try {
                orders.cancel(1, orderId, null);
              } catch (MembershipOrderException error) {
                refusal[0] = error.details().get("reason");
              }
              return validResult();
            });

    suggest(1, "draft").andExpect(status().isOk());

    assertThat(refusal[0]).isEqualTo("AI_USED");
    assertThat(periodAiCount(orderId)).isEqualTo(1);
    verify(toss, never()).cancel(anyString(), anyString(), anyLong(), anyString());
  }

  @Test
  void failureBeforeReachingModelDoesNotBlockRefund() throws Exception {
    String orderId = paidOrder(1);
    // AI 서비스 연결 실패는 모델을 부르지 않았으므로 이용권 AI 요청 수를 되돌린다.
    when(gateway.generate(any(), anyString())).thenThrow(CoverLetterAiTestErrors.unavailable());
    when(toss.cancel(anyString(), anyString(), anyLong(), anyString())).thenReturn(canceled(orderId));

    suggest(1, "draft").andExpect(status().isServiceUnavailable());

    assertThat(periodAiCount(orderId)).isZero();
    cancel(1, orderId, null).andExpect(status().isOk());
  }

  @Test
  void failureAfterModelCallCountsAsAiUseForRefund() throws Exception {
    String orderId = paidOrder(1);
    // 분량 미달은 모델을 호출한 뒤의 실패라 토큰을 썼으므로 "AI 사용"으로 본다.
    when(gateway.generate(any(), anyString())).thenThrow(CoverLetterAiTestErrors.lengthTargetNotMet());

    suggest(1, "draft");

    assertThat(periodAiCount(orderId)).isEqualTo(1);
    cancel(1, orderId, null).andExpect(refused("AI_USED"));
    verify(toss, never()).cancel(anyString(), anyString(), anyLong(), anyString());
  }

  @Test
  void aiRequestWhileRefundIsPendingUsesFreeLimitAndDoesNotTouchPeriod() throws Exception {
    String orderId = paidOrder(1);
    when(toss.cancel(anyString(), anyString(), anyLong(), anyString()))
        .thenThrow(new TossPaymentsException.Unknown("NETWORK_ERROR", "응답 없음"));
    when(toss.lookup(key(orderId))).thenThrow(new TossPaymentsException.Unknown("NETWORK_ERROR", "응답 없음"));
    cancel(1, orderId, null).andExpect(status().isServiceUnavailable());

    suggest(1, "draft").andExpect(status().isOk());

    assertThat(periodAiCount(orderId)).isZero();
    mvc.perform(get("/api/v1/membership").with(owner(1)))
        .andExpect(jsonPath("$.plan").value("FREE"))
        .andExpect(jsonPath("$.usage[0].used").value(1))
        .andExpect(jsonPath("$.usage[0].limit").value(3));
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

  /** 342 승인 흐름으로 결제 완료 주문과 PLUS 기간을 만든다. */
  private String paidOrder(long memberId) throws Exception {
    String orderId = createOrder(memberId);
    when(toss.confirm(eq(key(orderId)), eq(orderId), eq(4900L), anyString())).thenReturn(done(orderId));
    mvc.perform(
            post("/api/v1/membership/orders/" + orderId + "/confirm")
                .with(owner(memberId))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"paymentKey\":\"%s\",\"amount\":4900}".formatted(key(orderId))))
        .andExpect(status().isOk());
    return orderId;
  }

  private ResultActions cancel(long memberId, String orderId, String reason) throws Exception {
    var request =
        post("/api/v1/membership/orders/" + orderId + "/cancel").with(owner(memberId)).with(csrf());
    if (reason != null) {
      request.contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"%s\"}".formatted(reason));
    }
    return mvc.perform(request);
  }

  private ResultActions suggest(long memberId, String mode) throws Exception {
    return mvc.perform(
        post("/api/v1/cover-letter-ai/suggestions")
            .with(owner(memberId))
            .with(csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                """
                {"question":"지원 동기와 입사 후 목표를 작성해 주세요.",
                 "jobContext":"합성기업 백엔드 개발","maxLength":700,
                 "mode":"%s","currentAnswer":"기존 답변","questionConfirmed":true}
                """
                    .formatted(mode)));
  }

  private static org.springframework.test.web.servlet.ResultMatcher refused(String reason) {
    return result -> {
      status().isConflict().match(result);
      jsonPath("$.code").value("MEMBERSHIP_REFUND_NOT_ALLOWED").match(result);
      jsonPath("$.details.reason").value(reason).match(result);
    };
  }

  /** 주문마다 다른 합성 paymentKey. payment_key는 유일해야 한다. */
  private static String key(String orderId) {
    return "tgen_synthetic_" + orderId.substring(0, 8);
  }

  private TossPayment done(String orderId) {
    return new TossPayment(
        key(orderId), orderId, "DONE", 4900, "간편결제", clock.now.plusSeconds(1), null, null);
  }

  private TossPayment canceled(String orderId) {
    return new TossPayment(
        key(orderId),
        orderId,
        "CANCELED",
        4900,
        "간편결제",
        clock.now.plusSeconds(1),
        null,
        null,
        clock.now.plusSeconds(5));
  }

  private String orderStatus(String orderId) {
    return jdbc.queryForObject("SELECT status FROM membership_order WHERE id=?", String.class, orderId);
  }

  private int periodAiCount(String orderId) {
    return jdbc.queryForObject(
        "SELECT ai_request_count FROM member_membership WHERE order_id=?", Integer.class, orderId);
  }

  private static CoverLetterAiResult validResult() {
    return new CoverLetterAiResult(
        "gpt-5.4-nano",
        ANSWER,
        ANSWER.length(), 630, 679,
        700,
        List.of("경험과 질문을 연결했습니다."),
        List.of(),
        List.of(),
        List.of(),
        List.of(),
        false,
        false);
  }

  private static RequestPostProcessor owner(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.test", "합성회원" + id, "USER"),
            null,
            List.of()));
  }
}
