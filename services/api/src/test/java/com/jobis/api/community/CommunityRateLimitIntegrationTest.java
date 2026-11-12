package com.jobis.api.community;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 도배 방지 (S15P31B103-288). 다른 테스트에서는 꺼 두고 여기서만 켠다. 하루 한도는 시험하기 쉽게 글·댓글 3개, 새 주제 2개로 줄이고 작성
 * 간격(글 30초·댓글 10초)과 같은 내용 기간(글 24시간·댓글 10분)은 기본값을 쓴다.
 */
@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:community-rate;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH",
      "jobis.community.rate-limit-enabled=true",
      "jobis.community.post-daily-limit=3",
      "jobis.community.comment-daily-limit=3",
      "jobis.community.topic-daily-limit=2"
    })
@AutoConfigureMockMvc
class CommunityRateLimitIntegrationTest {

  /** 2026-11-11 10:00 KST. 한국 날짜가 바뀌는 시각은 2026-11-11T15:00Z다. */
  private static final Instant BASE = Instant.parse("2026-11-11T01:00:00Z");

  private static final Instant NEXT_KST_DAY = Instant.parse("2026-11-11T15:00:00Z");

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;
  @Autowired MutableClock clock;

  private Cookie writer;
  private Cookie reader;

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
  void setUp() throws Exception {
    clock.now = BASE;
    cleanDatabase();
    writer = signup("writer@example.com", "쓰는 다람쥐");
    reader = signup("reader@example.com", "읽는 펭귄");
  }

  @AfterEach
  void cleanDatabase() {
    // 댓글을 쓰면 글쓴이 알림을 남기므로 알림 표가 있어야 한다 (S15P31B103-291).
    new ResourceDatabasePopulator(new ClassPathResource("inquiry-notification-test-schema.sql"))
        .execute(jdbcTemplate.getDataSource());
    for (String table :
        new String[] {
          "notification",
          "content_report",
          "community_post_view",
          "community_poll_vote",
          "community_post_like",
          "community_comment",
          "community_poll_option",
          "community_member_block",
          "community_post",
          "community_topic",
          "member_session",
          "member_oauth_identity",
          "member_credential",
          "app_member"
        }) {
      jdbcTemplate.update("DELETE FROM " + table);
    }
  }

  @Test
  void postsNeedThirtySecondsBetweenThemButInputErrorsComeFirst() throws Exception {
    createPost(writer, "첫 글", "본문", null).andExpect(status().isCreated());

    at(Duration.ofSeconds(10));
    createPost(writer, "둘째 글", "본문", null)
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("COMMUNITY_RATE_LIMITED"))
        .andExpect(jsonPath("$.details.reason").value("POST_INTERVAL"))
        .andExpect(jsonPath("$.details.retryAfterSeconds").value("20"))
        .andExpect(jsonPath("$.message").value("글은 30초에 한 번 쓸 수 있어요. 잠시 후 다시 등록해 주세요."));
    // 입력값이 틀리면 도배 검사보다 먼저 400을 준다.
    createPost(writer, " ", "본문", null).andExpect(status().isBadRequest());
    // 다른 회원은 영향이 없다.
    createPost(reader, "다른 회원 글", "본문", null).andExpect(status().isCreated());

    at(Duration.ofSeconds(30));
    createPost(writer, "둘째 글", "본문", null).andExpect(status().isCreated());
  }

  @Test
  void postsAreLimitedPerKoreanDay() throws Exception {
    for (int i = 0; i < 3; i++) {
      at(Duration.ofSeconds(31L * i));
      createPost(writer, "글 " + i, "본문", null).andExpect(status().isCreated());
    }
    // 삭제해도 한도는 돌아오지 않는다.
    jdbcTemplate.update("UPDATE community_post SET author_deleted_at = created_at");

    at(Duration.ofSeconds(31L * 3));
    createPost(writer, "넷째 글", "본문", null)
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.details.reason").value("POST_DAILY_LIMIT"))
        .andExpect(
            jsonPath("$.details.retryAfterSeconds")
                .value(String.valueOf(Duration.between(clock.now, NEXT_KST_DAY).toSeconds())));

    clock.now = NEXT_KST_DAY;
    createPost(writer, "넷째 글", "본문", null).andExpect(status().isCreated());
  }

  @Test
  void samePostIsRejectedForTwentyFourHours() throws Exception {
    createPost(writer, "면접 후기", "질문 정리\\n\\n공유해요", null).andExpect(status().isCreated());

    at(Duration.ofMinutes(5));
    // 공백·줄바꿈만 다른 같은 글
    createPost(writer, "  면접   후기 ", "질문 정리 공유해요", null)
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.details.reason").value("DUPLICATE_POST"));
    // 본문이 다르면 같은 제목도 쓸 수 있다.
    createPost(writer, "면접 후기", "다른 내용", null).andExpect(status().isCreated());

    at(Duration.ofHours(24).plusMinutes(1));
    createPost(writer, "면접 후기", "질문 정리 공유해요", null).andExpect(status().isCreated());
  }

  @Test
  void commentsAreLimitedByIntervalDailyCountAndRepetition() throws Exception {
    long first = postId(createPost(writer, "첫 글", "본문", null));
    at(Duration.ofSeconds(31));
    long second = postId(createPost(writer, "둘째 글", "본문", null));

    comment(reader, first, "좋은 글이에요").andExpect(status().isCreated());
    at(Duration.ofSeconds(36));
    comment(reader, second, "다른 댓글")
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.details.reason").value("COMMENT_INTERVAL"));

    at(Duration.ofSeconds(45));
    comment(reader, first, "좋은   글이에요")
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.details.reason").value("DUPLICATE_COMMENT"));
    // 같은 내용이어도 다른 글이면 쓸 수 있다.
    comment(reader, second, "좋은 글이에요").andExpect(status().isCreated());
    at(Duration.ofSeconds(60));
    comment(reader, second, "셋째 댓글").andExpect(status().isCreated());

    at(Duration.ofSeconds(75));
    comment(reader, first, "넷째 댓글")
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.details.reason").value("COMMENT_DAILY_LIMIT"));
  }

  @Test
  void newTopicsAreLimitedPerDayButExistingTopicsCanBeUsed() throws Exception {
    createPost(writer, "글 1", "본문", "면접").andExpect(status().isCreated());
    at(Duration.ofSeconds(31));
    createPost(writer, "글 2", "본문", "자소서").andExpect(status().isCreated());

    at(Duration.ofSeconds(62));
    createPost(writer, "글 3", "본문", "코딩테스트")
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.details.reason").value("TOPIC_DAILY_LIMIT"))
        .andExpect(jsonPath("$.details.topicName").exists());
    // 실패한 요청은 글도 주제도 남기지 않는다.
    assertThat(
            jdbcTemplate.queryForObject("SELECT COUNT(*) FROM community_topic", Long.class))
        .isEqualTo(2L);

    // 실패한 요청은 글 간격에도 들어가지 않는다. 있는 주제는 고를 수 있다.
    createPost(writer, "글 3", "본문", " 면접 ").andExpect(status().isCreated());
  }

  private void at(Duration sinceBase) {
    clock.now = BASE.plus(sinceBase);
  }

  private ResultActions createPost(Cookie session, String title, String body, String topicName)
      throws Exception {
    String topic = topicName == null ? "null" : "\"%s\"".formatted(topicName);
    return send(
        post("/api/v1/community/posts"),
        session,
        "{\"type\":\"NORMAL\",\"title\":\"%s\",\"body\":\"%s\",\"topicName\":%s}"
            .formatted(title, body, topic));
  }

  private long postId(ResultActions result) throws Exception {
    MvcResult created = result.andExpect(status().isCreated()).andReturn();
    return ((Number) JsonPath.read(created.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private ResultActions comment(Cookie session, long postId, String body) throws Exception {
    return send(
        post("/api/v1/community/posts/{id}/comments", postId),
        session,
        "{\"body\":\"%s\"}".formatted(body));
  }

  private ResultActions send(MockHttpServletRequestBuilder request, Cookie session, String json)
      throws Exception {
    MockHttpServletRequestBuilder builder = withCsrf(request).cookie(session);
    if (json != null) {
      builder.contentType(MediaType.APPLICATION_JSON).content(json);
    }
    return mockMvc.perform(builder);
  }

  private Cookie signup(String email, String nickname) throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                withCsrf(post("/api/v1/auth/signup"))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {
                          "email": "%s",
                          "password": "safe-password1!",
                          "nickname": "%s",
                          "termsAgreed": true,
                          "privacyAgreed": true
                        }
                        """
                            .formatted(email, nickname)))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getCookie("JOBIS_SESSION");
  }

  private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request)
      throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return request.cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }
}
