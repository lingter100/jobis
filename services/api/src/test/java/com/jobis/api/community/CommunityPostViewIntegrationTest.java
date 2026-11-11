package com.jobis.api.community;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.community.service.CommunityPostViewCleanupService;
import jakarta.servlet.http.Cookie;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** 조회 수 하루 1회·작성자 제외·조회 기록 보관과 탈퇴 삭제 (S15P31B103-288, 요구사항 5.14.1절) */
@SpringBootTest(
    properties =
        "spring.datasource.url=jdbc:h2:mem:community-view;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH")
@AutoConfigureMockMvc
class CommunityPostViewIntegrationTest {

  /** 2026-11-10 23:30 KST (UTC 14:30). 한 시간 뒤면 UTC 날짜는 그대로지만 한국 날짜가 바뀐다. */
  private static final Instant BASE = Instant.parse("2026-11-10T14:30:00Z");

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;
  @Autowired MutableClock clock;
  @Autowired CommunityPostViewCleanupService cleanupService;

  private Cookie writer;
  private Cookie reader;
  private long readerId;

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
    writer = signup("writer@example.com", "글쓴 고양이");
    reader = signup("reader@example.com", "읽는 펭귄");
    readerId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM app_member WHERE email = ?", Long.class, "reader@example.com");
  }

  @AfterEach
  void cleanDatabase() {
    for (String table :
        new String[] {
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
  void sameMemberCountsOncePerKoreanDay() throws Exception {
    long postId = createPost(writer, "하루 한 번");

    viewCountAfterOpening(postId, reader, 1);
    clock.now = BASE.plus(Duration.ofMinutes(29)); // 23:59 KST, 같은 날
    viewCountAfterOpening(postId, reader, 1);

    clock.now = BASE.plus(Duration.ofHours(1)); // 다음 날 00:30 KST, UTC 날짜는 같다
    viewCountAfterOpening(postId, reader, 2);
    viewCountAfterOpening(postId, reader, 2);

    assertThat(
            jdbcTemplate.queryForList(
                "SELECT view_date FROM community_post_view WHERE post_id = ? ORDER BY view_date",
                LocalDate.class,
                postId))
        .containsExactly(LocalDate.of(2026, 11, 10), LocalDate.of(2026, 11, 11));
    mockMvc
        .perform(get("/api/v1/community/posts").cookie(reader).param("sort", "VIEWS"))
        .andExpect(jsonPath("$.items[0].viewCount").value(2));
  }

  @Test
  void differentMembersEachCount() throws Exception {
    long postId = createPost(writer, "여러 명");
    Cookie other = signup("other@example.com", "다른 수달");

    viewCountAfterOpening(postId, reader, 1);
    viewCountAfterOpening(postId, other, 2);
    viewCountAfterOpening(postId, reader, 2);
  }

  @Test
  void authorsOwnViewIsNotCountedOrRecorded() throws Exception {
    long postId = createPost(writer, "내 글");

    viewCountAfterOpening(postId, writer, 0);
    clock.now = BASE.plus(Duration.ofDays(1));
    viewCountAfterOpening(postId, writer, 0);

    assertThat(viewRows(postId)).isZero();
  }

  @Test
  void invisiblePostLeavesNoViewRecord() throws Exception {
    long postId = createPost(writer, "숨길 글");
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?", Timestamp.from(BASE), postId);

    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId).cookie(reader))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("POST_NOT_FOUND"));

    assertThat(viewRows(postId)).isZero();
    assertThat(viewCount(postId)).isZero();
  }

  @Test
  void withdrawalDeletesViewRecordsButKeepsViewCount() throws Exception {
    long postId = createPost(writer, "탈퇴 전 본 글");
    viewCountAfterOpening(postId, reader, 1);

    send(
            post("/api/v1/account/withdrawal"),
            reader,
            """
            {"password":"safe-password1!","confirmation":"회원 탈퇴"}
            """)
        .andExpect(status().isNoContent());

    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM community_post_view WHERE member_id = ?",
                Integer.class,
                readerId))
        .isZero();
    assertThat(viewCount(postId)).isEqualTo(1);
  }

  @Test
  void cleanupKeepsTodayAndPreviousSevenDays() throws Exception {
    long postId = createPost(writer, "오래된 기록");
    LocalDate today = LocalDate.of(2026, 11, 10);
    for (int daysAgo : new int[] {0, 7, 8, 30}) {
      jdbcTemplate.update(
          "INSERT INTO community_post_view (post_id, member_id, view_date, created_at)"
              + " VALUES (?, ?, ?, ?)",
          postId,
          readerId,
          Date.valueOf(today.minusDays(daysAgo)),
          Timestamp.from(BASE));
    }

    assertThat(cleanupService.run(BASE)).isEqualTo(2);

    assertThat(
            jdbcTemplate.queryForList(
                "SELECT view_date FROM community_post_view WHERE post_id = ? ORDER BY view_date",
                LocalDate.class,
                postId))
        .containsExactly(today.minusDays(7), today);
  }

  private void viewCountAfterOpening(long postId, Cookie session, int expected) throws Exception {
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId).cookie(session))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.viewCount").value(expected));
  }

  private int viewRows(long postId) {
    return jdbcTemplate.queryForObject(
        "SELECT COUNT(*) FROM community_post_view WHERE post_id = ?", Integer.class, postId);
  }

  private int viewCount(long postId) {
    return jdbcTemplate.queryForObject(
        "SELECT view_count FROM community_post WHERE id = ?", Integer.class, postId);
  }

  private long createPost(Cookie session, String title) throws Exception {
    MvcResult result =
        send(
                post("/api/v1/community/posts"),
                session,
                "{\"type\":\"NORMAL\",\"title\":\"%s\",\"body\":\"본문\"}".formatted(title))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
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
