package com.jobis.api.community;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Duration;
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

/** 내 활동: 내 댓글·좋아요한 글 (S15P31B103-288). 피드와 같은 노출 조건을 따른다. */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityActivityIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie writer;
  private Cookie reader;

  @BeforeEach
  void setUp() throws Exception {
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
  void myCommentsAreNewestFirstAndSkipHiddenCommentsAndInvisiblePosts() throws Exception {
    long visible = createPost(writer, "보이는 글", "본문", null);
    long hiddenPost = createPost(writer, "숨긴 글", "본문", null);
    long removedPost = createPost(writer, "지운 글", "본문", null);
    Cookie troll = signup("troll@example.com", "시끄러운 까치");
    long trollPost = createPost(troll, "차단할 회원의 글", "본문", null);

    long first = comment(reader, visible, "첫 댓글");
    long hiddenComment = comment(reader, visible, "숨겨질 댓글");
    long second = comment(reader, visible, "둘째 댓글");
    comment(reader, hiddenPost, "숨긴 글의 댓글");
    comment(reader, removedPost, "지운 글의 댓글");
    comment(reader, trollPost, "차단할 회원 글의 댓글");
    comment(writer, visible, "남의 댓글");
    Instant now = Instant.now();
    jdbcTemplate.update(
        "UPDATE community_comment SET deleted_at = ? WHERE id = ?",
        Timestamp.from(now),
        hiddenComment);
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?", Timestamp.from(now), hiddenPost);
    send(delete("/api/v1/community/posts/{id}", removedPost), writer, null)
        .andExpect(status().isNoContent());
    send(
            post("/api/v1/community/blocks"),
            reader,
            "{\"memberId\":%d}".formatted(memberId("troll@example.com")))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/v1/community/me/comments").cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(second))
        .andExpect(jsonPath("$.items[0].body").value("둘째 댓글"))
        .andExpect(jsonPath("$.items[0].post.id").value(visible))
        .andExpect(jsonPath("$.items[0].post.title").value("보이는 글"))
        .andExpect(jsonPath("$.items[0].post.type").value("NORMAL"))
        .andExpect(jsonPath("$.items[1].id").value(first))
        .andExpect(jsonPath("$.hasNext").value(false));
    mockMvc
        .perform(get("/api/v1/community/me/comments").param("size", "1").cookie(reader))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.hasNext").value(true));
    mockMvc.perform(get("/api/v1/community/me/comments")).andExpect(status().isUnauthorized());
  }

  @Test
  void likedPostsAreOrderedByWhenILikedThemAndFollowFeedVisibility() throws Exception {
    long older = createPost(writer, "먼저 좋아한 글", "본문", null);
    long newer = createPost(writer, "나중에 좋아한 글", "본문", "면접");
    long hidden = createPost(writer, "숨긴 글", "본문", null);
    long cancelled = createPost(writer, "좋아요 취소한 글", "본문", null);
    long othersLike = createPost(writer, "남만 좋아한 글", "본문", null);
    for (long postId : new long[] {newer, older, hidden, cancelled}) {
      send(post("/api/v1/community/posts/{id}/likes", postId), reader, null)
          .andExpect(status().isOk());
    }
    send(post("/api/v1/community/posts/{id}/likes", othersLike), writer, null)
        .andExpect(status().isOk());
    send(delete("/api/v1/community/posts/{id}/likes", cancelled), reader, null)
        .andExpect(status().isOk());
    // 좋아요 누른 순서를 글 작성 순서와 다르게 둔다: older를 먼저, newer를 나중에 누른 것으로 한다.
    Instant now = Instant.now();
    jdbcTemplate.update(
        "UPDATE community_post_like SET created_at = ? WHERE post_id = ?",
        Timestamp.from(now.minus(Duration.ofHours(2))),
        older);
    jdbcTemplate.update(
        "UPDATE community_post_like SET created_at = ? WHERE post_id = ?",
        Timestamp.from(now.minus(Duration.ofHours(1))),
        newer);
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?", Timestamp.from(now), hidden);

    mockMvc
        .perform(get("/api/v1/community/me/likes").cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(newer))
        .andExpect(jsonPath("$.items[0].likedByMe").value(true))
        .andExpect(jsonPath("$.items[0].topic.name").value("면접"))
        .andExpect(jsonPath("$.items[0].author.nickname").value("쓰는 다람쥐"))
        .andExpect(jsonPath("$.items[1].id").value(older))
        .andExpect(jsonPath("$.limited").value(false));
    mockMvc.perform(get("/api/v1/community/me/likes")).andExpect(status().isUnauthorized());
  }

  private long comment(Cookie session, long postId, String body) throws Exception {
    MvcResult result =
        send(
                post("/api/v1/community/posts/{id}/comments", postId),
                session,
                "{\"body\":\"%s\"}".formatted(body))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private long memberId(String email) {
    return jdbcTemplate.queryForObject(
        "SELECT id FROM app_member WHERE email = ?", Long.class, email);
  }

  private long createPost(Cookie session, String title, String body, String topicName)
      throws Exception {
    String topic = topicName == null ? "null" : "\"%s\"".formatted(topicName);
    MvcResult result =
        send(
                post("/api/v1/community/posts"),
                session,
                "{\"type\":\"NORMAL\",\"title\":\"%s\",\"body\":\"%s\",\"topicName\":%s}"
                    .formatted(title, body, topic))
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
