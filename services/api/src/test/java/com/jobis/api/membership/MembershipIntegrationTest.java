package com.jobis.api.membership;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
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

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.coverletterai.CoverLetterAiGateway;
import com.jobis.api.coverletterai.CoverLetterAiResult;
import com.jobis.api.coverletterai.CoverLetterAiTestErrors;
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

/** 등급별 하루 AI 한도와 내 멤버십 조회 (S15P31B103-341, ADR-0149). AI 서비스는 gateway를 대신해 시험한다. */
@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:membership;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:membership-test-schema.sql",
      "jobis.membership.ai-daily-limit-enabled=true"
    })
@AutoConfigureMockMvc
class MembershipIntegrationTest {
  private static final String SUGGEST = "/api/v1/cover-letter-ai/suggestions";
  /** maxLength 700 문항의 최소(630)·목표(679) 분량 검증을 통과하는 합성 답변 (c886542b 자소서 목표 분량 검증). */
  private static final String ANSWER = "가".repeat(679);
  /** 2026-11-10 12:00 KST. 테스트마다 하루씩 미뤄 기존 1분 5건 제한의 메모리 상태가 다음 테스트로 넘어가지 않게 한다. */
  private static final Instant BASE = Instant.parse("2026-11-10T03:00:00Z");

  private static int testIndex = 0;

  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired MutableClock clock;
  @MockitoBean CoverLetterAiGateway gateway;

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
    clock.now = BASE.plus(Duration.ofDays(testIndex++));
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
    reset(gateway);
    when(gateway.generate(any(), anyString())).thenReturn(validResult());
  }

  @Test
  void freeMemberSeesDefaultLimitsAndNextKoreanMidnight() throws Exception {
    mvc.perform(get("/api/v1/membership").with(owner(1)))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.plan").value("FREE"))
        .andExpect(jsonPath("$.plusEndsAt").doesNotExist())
        .andExpect(jsonPath("$.currentPeriod").doesNotExist())
        .andExpect(jsonPath("$.usage[0].taskType").value("DRAFT"))
        .andExpect(jsonPath("$.usage[0].used").value(0))
        .andExpect(jsonPath("$.usage[0].limit").value(3))
        .andExpect(jsonPath("$.usage[1].taskType").value("REVISION"))
        .andExpect(jsonPath("$.usage[1].limit").value(5))
        .andExpect(jsonPath("$.resetsAt").value(nextKoreanMidnight(clock.now).toString()));
  }

  @Test
  void membershipRequiresLogin() throws Exception {
    mvc.perform(get("/api/v1/membership")).andExpect(status().isUnauthorized());
  }

  @Test
  void activePeriodGivesPlusLimitsAndChainedPeriodsExtendEndTime() throws Exception {
    Instant now = clock.now;
    long current = insertPeriod(1, now.minus(Duration.ofDays(1)), now.plus(Duration.ofDays(2)));
    insertPeriod(1, now.plus(Duration.ofDays(2)), now.plus(Duration.ofDays(32)));
    // 끊긴 기간은 만료 시각에 포함하지 않는다.
    insertPeriod(1, now.plus(Duration.ofDays(40)), now.plus(Duration.ofDays(50)));

    mvc.perform(get("/api/v1/membership").with(owner(1)))
        .andExpect(jsonPath("$.plan").value("PLUS"))
        .andExpect(jsonPath("$.currentPeriod.id").value(current))
        .andExpect(jsonPath("$.currentPeriod.source").value("ADMIN"))
        .andExpect(jsonPath("$.plusEndsAt").value(now.plus(Duration.ofDays(32)).toString()))
        .andExpect(jsonPath("$.usage[0].limit").value(30))
        .andExpect(jsonPath("$.usage[1].limit").value(50));
    mvc.perform(get("/api/v1/membership").with(owner(2))).andExpect(jsonPath("$.plan").value("FREE"));
  }

  @Test
  void expiredOrRevokedPeriodFallsBackToFree() throws Exception {
    Instant now = clock.now;
    insertPeriod(1, now.minus(Duration.ofDays(30)), now.minus(Duration.ofSeconds(1)));
    long revoked = insertPeriod(1, now.minus(Duration.ofDays(1)), now.plus(Duration.ofDays(29)));
    jdbc.update(
        "UPDATE member_membership SET revoked_at=?, revoke_reason='ADMIN_REVOKE' WHERE id=?",
        Timestamp.from(now),
        revoked);

    mvc.perform(get("/api/v1/membership").with(owner(1)))
        .andExpect(jsonPath("$.plan").value("FREE"))
        .andExpect(jsonPath("$.usage[0].limit").value(3));
  }

  @Test
  void freeDraftLimitBlocksBeforeCallingAiAndKeepsOtherTasksAndMembers() throws Exception {
    for (int i = 0; i < 3; i++) suggest(1, "draft").andExpect(status().isOk());

    suggest(1, "draft")
        .andExpect(status().isTooManyRequests())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.code").value("AI_DAILY_LIMIT_EXCEEDED"))
        .andExpect(jsonPath("$.message").value("오늘 AI 초안 한도 3회를 모두 사용했습니다. 한국 시간 0시에 초기화됩니다."))
        .andExpect(jsonPath("$.details.taskType").value("DRAFT"))
        .andExpect(jsonPath("$.details.limit").value("3"))
        .andExpect(jsonPath("$.details.plan").value("FREE"))
        .andExpect(jsonPath("$.details.resetsAt").value(nextKoreanMidnight(clock.now).toString()))
        .andExpect(jsonPath("$.details.requestId").doesNotExist());
    verify(gateway, times(3)).generate(any(), anyString());
    assertThat(used(1, "DRAFT")).isEqualTo(3);

    suggest(1, "revise").andExpect(status().isOk());
    suggest(2, "draft").andExpect(status().isOk());
    assertThat(used(1, "REVISION")).isEqualTo(1);
    assertThat(used(2, "DRAFT")).isEqualTo(1);
    mvc.perform(get("/api/v1/membership").with(owner(1)))
        .andExpect(jsonPath("$.usage[0].used").value(3))
        .andExpect(jsonPath("$.usage[1].used").value(1));
  }

  @Test
  void usageResetsAtKoreanMidnight() throws Exception {
    // 2026-11-xx 23:59:59 KST
    Instant beforeMidnight = nextKoreanMidnight(clock.now).minusSeconds(1);
    clock.now = beforeMidnight;
    for (int i = 0; i < 3; i++) suggest(1, "draft").andExpect(status().isOk());
    suggest(1, "draft").andExpect(status().isTooManyRequests());

    clock.now = beforeMidnight.plusSeconds(61);
    suggest(1, "draft").andExpect(status().isOk());
    mvc.perform(get("/api/v1/membership").with(owner(1)))
        .andExpect(jsonPath("$.usage[0].used").value(1));
  }

  @Test
  void failureAfterModelCallCountsUsage() throws Exception {
    // 글자 수가 맞지 않는 결과는 기존 검증에서 502로 막히지만 모델은 이미 호출해 토큰을 썼다(S15P31B103-344).
    when(gateway.generate(any(), anyString()))
        .thenReturn(
            new CoverLetterAiResult(
                "gpt-5.4-nano",
                ANSWER,
                ANSWER.length() + 1,
                630,
                679,
                700,
                List.of("이유"),
                List.of(),
                List.of(),
                List.of(),
                List.of(),
                false,
                false));
    suggest(1, "draft").andExpect(status().isBadGateway());
    assertThat(used(1, "DRAFT")).isEqualTo(1);

    when(gateway.generate(any(), anyString())).thenThrow(CoverLetterAiTestErrors.lengthTargetNotMet());
    suggest(1, "draft");
    assertThat(used(1, "DRAFT")).isEqualTo(2);
  }

  @Test
  void failureBeforeReachingModelDoesNotCountUsage() throws Exception {
    when(gateway.generate(any(), anyString())).thenThrow(CoverLetterAiTestErrors.unavailable());
    suggest(1, "draft").andExpect(status().isServiceUnavailable());
    assertThat(used(1, "DRAFT")).isZero();
  }

  @Test
  void existingPerMinuteLimitRejectionDoesNotCountUsage() throws Exception {
    insertPeriod(1, clock.now.minus(Duration.ofDays(1)), clock.now.plus(Duration.ofDays(29)));
    for (int i = 0; i < 5; i++) suggest(1, "draft").andExpect(status().isOk());

    suggest(1, "draft")
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("COVER_LETTER_AI_RATE_LIMITED"));
    assertThat(used(1, "DRAFT")).isEqualTo(5);
  }

  @Test
  void successfulRequestDuringPlusCountsTowardThatPeriod() throws Exception {
    long period = insertPeriod(1, clock.now.minus(Duration.ofDays(1)), clock.now.plus(Duration.ofDays(29)));
    suggest(1, "draft").andExpect(status().isOk());
    suggest(1, "revise").andExpect(status().isOk());

    Integer count =
        jdbc.queryForObject(
            "SELECT ai_request_count FROM member_membership WHERE id=?", Integer.class, period);
    assertThat(count).isEqualTo(2);
  }

  private ResultActions suggest(long memberId, String mode) throws Exception {
    return mvc.perform(
        post(SUGGEST)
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

  private long insertPeriod(long memberId, Instant startsAt, Instant endsAt) {
    jdbc.update(
        """
        INSERT INTO member_membership(member_id,plan,source,starts_at,ends_at,created_at)
        VALUES (?, 'PLUS', 'ADMIN', ?, ?, ?)
        """,
        memberId,
        Timestamp.from(startsAt),
        Timestamp.from(endsAt),
        Timestamp.from(clock.now));
    return jdbc.queryForObject(
        "SELECT MAX(id) FROM member_membership WHERE member_id=?", Long.class, memberId);
  }

  private int used(long memberId, String task) {
    Integer value =
        jdbc.queryForObject(
            "SELECT COALESCE(SUM(request_count),0) FROM ai_usage WHERE member_id=? AND task_type=?",
            Integer.class,
            memberId,
            task);
    return value == null ? 0 : value;
  }

  private static Instant nextKoreanMidnight(Instant now) {
    ZoneId korea = ZoneId.of("Asia/Seoul");
    return now.atZone(korea).toLocalDate().plusDays(1).atStartOfDay(korea).toInstant();
  }

  private static CoverLetterAiResult validResult() {
    return new CoverLetterAiResult(
        "gpt-5.4-nano",
        ANSWER,
        ANSWER.length(),
        630,
        679,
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
