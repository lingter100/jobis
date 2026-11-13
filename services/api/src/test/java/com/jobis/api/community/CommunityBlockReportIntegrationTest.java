package com.jobis.api.community;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasItems;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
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

/** 스토리 4: 사용자 차단·해제·차단 목록, 차단 필터, 신고 */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityBlockReportIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie viewer;
  private Cookie troll;
  private long trollId;
  private long viewerId;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    viewer = signup("viewer@example.com", "살펴보는 풍뎅이");
    troll = signup("troll@example.com", "불편한 사람");
    viewerId = memberId("viewer@example.com");
    trollId = memberId("troll@example.com");
  }

  /** 다른 테스트의 회원 삭제가 FK에 막히지 않도록 커뮤니티 테이블부터 비운다. */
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
  void blockingHidesPostsAndCommentsUntilUnblocked() throws Exception {
    long trollPost = createPost(troll, "차단될 사람의 글");
    long viewerPost = createPost(viewer, "내 글");
    comment(troll, viewerPost, "불편한 댓글").andExpect(status().isCreated());

    block(trollId)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.memberId").value(trollId))
        .andExpect(jsonPath("$.nickname").value("불편한 사람"))
        .andExpect(jsonPath("$.blockedAt").exists());

    mockMvc
        .perform(get("/api/v1/community/posts").cookie(viewer).param("sort", "LATEST"))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].title").value("내 글"));
    mockMvc
        .perform(get("/api/v1/community/posts/popular").cookie(viewer))
        .andExpect(jsonPath("$.items.length()").value(1));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", trollPost).cookie(viewer))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("POST_NOT_FOUND"));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}/comments", viewerPost).cookie(viewer))
        .andExpect(jsonPath("$.items.length()").value(0));
    // 차단은 단방향이다. 차단당한 쪽에서는 그대로 보인다.
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", viewerPost).cookie(troll))
        .andExpect(status().isOk());

    send(delete("/api/v1/community/blocks/{id}", trollId), viewer, null)
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/api/v1/community/posts/{id}", trollPost).cookie(viewer))
        .andExpect(status().isOk());
    mockMvc
        .perform(get("/api/v1/community/posts/{id}/comments", viewerPost).cookie(viewer))
        .andExpect(jsonPath("$.items[0].body").value("불편한 댓글"));
  }

  @Test
  void blockedAuthorsPostCannotBeLikedVotedOrCommented() throws Exception {
    long trollPoll = createPoll(troll, "질문");
    block(trollId).andExpect(status().isOk());
    long optionId =
        jdbcTemplate.queryForObject(
            "SELECT MIN(id) FROM community_poll_option WHERE post_id = ?", Long.class, trollPoll);
    long viewsBefore = viewCount(trollPoll);

    send(post("/api/v1/community/posts/{id}/likes", trollPoll), viewer, null)
        .andExpect(status().isNotFound());
    send(
            post("/api/v1/community/posts/{id}/votes", trollPoll),
            viewer,
            "{\"optionId\":%d}".formatted(optionId))
        .andExpect(status().isNotFound());
    comment(viewer, trollPoll, "댓글").andExpect(status().isNotFound());
    mockMvc
        .perform(get("/api/v1/community/posts/{id}/poll", trollPoll).cookie(viewer))
        .andExpect(status().isNotFound());
    // 보이지 않는 글은 조회 수도 오르지 않는다.
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", trollPoll).cookie(viewer))
        .andExpect(status().isNotFound());
    assertThat(viewCount(trollPoll)).isEqualTo(viewsBefore);
  }

  @Test
  void blockListShowsNicknamesAndBlockIsIdempotent() throws Exception {
    signup("other@example.com", "다른 사람");
    long otherId = memberId("other@example.com");

    block(trollId).andExpect(status().isOk());
    block(trollId).andExpect(status().isOk());
    block(otherId).andExpect(status().isOk());

    mockMvc
        .perform(get("/api/v1/community/blocks").cookie(viewer))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[*].nickname").value(hasItems("불편한 사람", "다른 사람")))
        .andExpect(jsonPath("$.items[0].email").doesNotExist());

    send(delete("/api/v1/community/blocks/{id}", trollId), viewer, null)
        .andExpect(status().isNoContent());
    send(delete("/api/v1/community/blocks/{id}", trollId), viewer, null)
        .andExpect(status().isNoContent());
    mockMvc
        .perform(get("/api/v1/community/blocks").cookie(viewer))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].memberId").value(otherId));
  }

  @Test
  void blockRejectsSelfAndMissingMember() throws Exception {
    block(viewerId)
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("CANNOT_BLOCK_SELF"));
    block(987654)
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("MEMBER_NOT_FOUND"));
    mockMvc.perform(get("/api/v1/community/blocks")).andExpect(status().isUnauthorized());
  }

  @Test
  void postCommentAndMemberCanBeReportedOnce() throws Exception {
    long trollPost = createPost(troll, "신고될 글");
    MvcResult commentResult = comment(troll, trollPost, "신고될 댓글").andReturn();
    long commentId =
        ((Number) JsonPath.read(commentResult.getResponse().getContentAsString(), "$.id"))
            .longValue();

    report("POST", trollPost, "  [욕설·비방] 심한 표현  ").andExpect(status().isCreated());
    report("COMMENT", commentId, "[스팸·광고]").andExpect(status().isCreated());
    report("MEMBER", trollId, "[기타] 반복적으로 불쾌한 글을 씀")
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.id").isNumber());

    report("POST", trollPost, "[욕설·비방] 다시")
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ALREADY_REPORTED"));

    assertThat(
            jdbcTemplate.queryForList(
                "SELECT target_type, status, reason FROM content_report"
                    + " WHERE reporter_id = ? ORDER BY id",
                viewerId))
        .hasSize(3)
        .allSatisfy(row -> assertThat(row.get("status")).isEqualTo("RECEIVED"))
        .first()
        .satisfies(row -> assertThat(row.get("reason")).isEqualTo("[욕설·비방] 심한 표현"));
  }

  @Test
  void reportIsValidated() throws Exception {
    long viewerPost = createPost(viewer, "내 글");

    report("POST", viewerPost, "[기타] 내 글")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("CANNOT_REPORT_SELF"));
    report("MEMBER", viewerId, "[기타] 나")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("CANNOT_REPORT_SELF"));
    report("POST", 987654, "[기타] 없는 글").andExpect(status().isNotFound());
    report("COMMENT", 987654, "[기타] 없는 댓글")
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("COMMENT_NOT_FOUND"));
    report("MEMBER", trollId, "   ")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.reason").exists());
    report("MEMBER", trollId, "가".repeat(501))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.reason").exists());
    assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_report", Long.class))
        .isZero();
  }

  private ResultActions block(long memberId) throws Exception {
    return send(
        post("/api/v1/community/blocks"), viewer, "{\"memberId\":%d}".formatted(memberId));
  }

  private ResultActions report(String type, long targetId, String reason) throws Exception {
    return send(
        post("/api/v1/community/reports"),
        viewer,
        """
        {"targetType":"%s","targetId":%d,"reason":"%s"}
        """
            .formatted(type, targetId, reason));
  }

  private ResultActions comment(Cookie session, long postId, String body) throws Exception {
    return send(
        post("/api/v1/community/posts/{id}/comments", postId),
        session,
        "{\"body\":\"%s\"}".formatted(body));
  }

  private long createPost(Cookie session, String title) throws Exception {
    MvcResult result =
        send(
                post("/api/v1/community/posts"),
                session,
                """
                {"type":"NORMAL","title":"%s","body":"본문"}
                """
                    .formatted(title))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private long createPoll(Cookie session, String question) throws Exception {
    MvcResult result =
        send(
                post("/api/v1/community/posts"),
                session,
                """
                {"type":"POLL","title":"%s","options":["가","나"]}
                """
                    .formatted(question))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private long viewCount(long postId) {
    return jdbcTemplate.queryForObject(
        "SELECT view_count FROM community_post WHERE id = ?", Long.class, postId);
  }

  private long memberId(String email) {
    return jdbcTemplate.queryForObject(
        "SELECT id FROM app_member WHERE email = ?", Long.class, email);
  }

  private ResultActions send(MockHttpServletRequestBuilder request, Cookie session, String json)
      throws Exception {
    MockHttpServletRequestBuilder builder = withCsrf(request).cookie(session);
    if (json != null) {
      builder.contentType(MediaType.APPLICATION_JSON).content(json);
    }
    return mockMvc.perform(builder);
  }

  private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request)
      throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return request.cookie(csrfCookie).header("X-XSRF-TOKEN", token);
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
}
