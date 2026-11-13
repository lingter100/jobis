package com.jobis.api.community;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import org.assertj.core.api.Assertions;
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

/** 본인 글 삭제(숨김) (요구사항 5.14.1절, WF-CMT-02) */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityPostDeleteIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie writer;
  private Cookie reader;
  private long writerId;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    writer = signup("writer@example.com", "지우는 너구리");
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
  void authorDeletesOwnPostAndItDisappearsEverywhere() throws Exception {
    long deleted = createPost(writer, "지울 글");
    long kept = createPost(writer, "남길 글");
    send(post("/api/v1/community/posts/{id}/comments", deleted), reader, "{\"body\":\"댓글\"}")
        .andExpect(status().isCreated());

    send(delete("/api/v1/community/posts/{id}", deleted), writer, null)
        .andExpect(status().isNoContent());

    // 행은 남고 작성자 삭제 시각만 기록된다. 관리자 숨김 컬럼은 그대로다.
    Assertions.assertThat(
            jdbcTemplate.queryForMap(
                "SELECT deleted_at, author_deleted_at FROM community_post WHERE id = ?", deleted))
        .satisfies(
            row -> {
              Assertions.assertThat(row.get("deleted_at")).isNull();
              Assertions.assertThat(row.get("author_deleted_at")).isNotNull();
            });

    mockMvc
        .perform(get("/api/v1/community/posts").cookie(reader))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(kept));
    mockMvc
        .perform(get("/api/v1/community/posts/popular"))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(kept));
    mockMvc
        .perform(get("/api/v1/community/members/{id}/posts", writerId).cookie(reader))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(kept));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", deleted).cookie(writer))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("POST_NOT_FOUND"));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}/comments", deleted).cookie(reader))
        .andExpect(status().isNotFound());
    send(post("/api/v1/community/posts/{id}/likes", deleted), reader, null)
        .andExpect(status().isNotFound());
    send(post("/api/v1/community/posts/{id}/comments", deleted), reader, "{\"body\":\"늦은 댓글\"}")
        .andExpect(status().isNotFound());
    send(
            post("/api/v1/community/reports"),
            reader,
            "{\"targetType\":\"POST\",\"targetId\":%d,\"reason\":\"광고\"}".formatted(deleted))
        .andExpect(status().isNotFound());
  }

  @Test
  void onlyAuthorCanDeleteAndRepeatedDeleteIsNoContent() throws Exception {
    long postId = createPost(writer, "내 글");

    send(delete("/api/v1/community/posts/{id}", postId), reader, null)
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("NOT_POST_AUTHOR"));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId).cookie(reader))
        .andExpect(status().isOk());

    send(delete("/api/v1/community/posts/{id}", postId), writer, null)
        .andExpect(status().isNoContent());
    send(delete("/api/v1/community/posts/{id}", postId), writer, null)
        .andExpect(status().isNoContent());
    send(delete("/api/v1/community/posts/{id}", 987654), writer, null)
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("POST_NOT_FOUND"));
    mockMvc
        .perform(withCsrf(delete("/api/v1/community/posts/{id}", postId)))
        .andExpect(status().isUnauthorized());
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
