package com.jobis.api.community;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Instant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** 탈퇴 회원의 작성자 익명화와 정지 회원의 작성 차단 (요구사항 5.14.1절) */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityMemberStatusIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie writer;
  private Cookie reader;
  private long writerId;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    writer = signup("writer@example.com", "떠나는 너구리");
    reader = signup("reader@example.com", "읽는 펭귄");
    writerId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM app_member WHERE email = ?", Long.class, "writer@example.com");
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
  void withdrawnAuthorIsShownAsWithdrawnUserWithoutMemberId() throws Exception {
    long postId = createPost(writer, "탈퇴 전에 쓴 글");
    send(post("/api/v1/community/posts/{id}/comments", postId), writer, "{\"body\":\"남긴 댓글\"}")
        .andExpect(status().isCreated());
    // 계정 탈퇴 서비스와 같은 상태로 바꾼다 (닉네임·이메일 비식별화, WITHDRAWN).
    jdbcTemplate.update(
        "UPDATE app_member SET status = 'WITHDRAWN', nickname = ?, email = ?, deleted_at = ?"
            + " WHERE id = ?",
        "탈퇴회원" + writerId,
        "withdrawn+" + writerId + "@deleted.invalid",
        Timestamp.from(Instant.now()),
        writerId);

    mockMvc
        .perform(get("/api/v1/community/posts").cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].id").value(postId))
        .andExpect(jsonPath("$.items[0].author.memberId").doesNotExist())
        .andExpect(jsonPath("$.items[0].author.nickname").value("탈퇴한 사용자"))
        .andExpect(jsonPath("$.items[0].author.withdrawn").value(true));
    mockMvc
        .perform(get("/api/v1/community/posts/popular"))
        .andExpect(jsonPath("$.items[0].author.nickname").value("탈퇴한 사용자"))
        .andExpect(jsonPath("$.items[0].author.memberId").doesNotExist());
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId).cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.author.nickname").value("탈퇴한 사용자"))
        .andExpect(jsonPath("$.author.memberId").doesNotExist())
        .andExpect(jsonPath("$.author.withdrawn").value(true));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}/comments", postId).cookie(reader))
        .andExpect(jsonPath("$.items[0].body").value("남긴 댓글"))
        .andExpect(jsonPath("$.items[0].author.nickname").value("탈퇴한 사용자"))
        .andExpect(jsonPath("$.items[0].author.memberId").doesNotExist());

    // 다른 회원의 표시는 바뀌지 않는다.
    long readerPost = createPost(reader, "남아 있는 회원의 글");
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", readerPost).cookie(reader))
        .andExpect(jsonPath("$.author.nickname").value("읽는 펭귄"))
        .andExpect(jsonPath("$.author.withdrawn").value(false));

    // 탈퇴한 회원의 사용자별 글 목록은 없는 회원처럼 404다.
    mockMvc
        .perform(get("/api/v1/community/members/{id}/posts", writerId).cookie(reader))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("MEMBER_NOT_FOUND"));

    // 탈퇴한 회원의 글은 계속 신고할 수 있다.
    send(
            post("/api/v1/community/reports"),
            reader,
            "{\"targetType\":\"POST\",\"targetId\":%d,\"reason\":\"광고\"}".formatted(postId))
        .andExpect(status().isCreated());
  }

  @Test
  void suspendedMemberCannotWriteWithExistingSession() throws Exception {
    long postId = createPost(writer, "정지 전에 쓴 글");
    jdbcTemplate.update("UPDATE app_member SET status = 'SUSPENDED' WHERE id = ?", writerId);

    send(
            post("/api/v1/community/posts"),
            writer,
            "{\"type\":\"NORMAL\",\"title\":\"정지 후 글\",\"body\":\"본문\"}")
        .andExpect(status().isUnauthorized());
    send(post("/api/v1/community/posts/{id}/comments", postId), writer, "{\"body\":\"댓글\"}")
        .andExpect(status().isUnauthorized());
    send(post("/api/v1/community/posts/{id}/likes", postId), writer, null)
        .andExpect(status().isUnauthorized());

    // 신고가 없는 기존 글은 그대로 보이고 작성자 표시도 바뀌지 않는다.
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId).cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.author.nickname").value("떠나는 너구리"))
        .andExpect(jsonPath("$.author.withdrawn").value(false));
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
