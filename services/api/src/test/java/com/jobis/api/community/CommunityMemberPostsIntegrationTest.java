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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** 스토리 5: 사용자별 작성 글 목록 */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityMemberPostsIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie viewer;
  private Cookie writer;
  private long writerId;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    viewer = signup("viewer@example.com", "살펴보는 풍뎅이");
    writer = signup("writer@example.com", "무서운 모기");
    writerId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM app_member WHERE email = ?", Long.class, "writer@example.com");
  }

  /** 다른 테스트의 회원 삭제가 FK에 막히지 않도록 커뮤니티 테이블부터 비운다. */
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
  void listsOnlyThatMembersPostsNewestFirstWithNicknameOnly() throws Exception {
    long first = createPost(writer, "첫 글");
    createPost(writer, "둘째 글");
    long third = createPost(writer, "셋째 글");
    createPost(viewer, "다른 사람 글");
    send(post("/api/v1/community/posts/{id}/likes", first), viewer).andExpect(status().isOk());

    mockMvc
        .perform(
            get("/api/v1/community/members/{id}/posts", writerId).cookie(viewer).param("size", "2"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.member.memberId").value(writerId))
        .andExpect(jsonPath("$.member.nickname").value("무서운 모기"))
        .andExpect(jsonPath("$.member.email").doesNotExist())
        .andExpect(jsonPath("$.blocked").value(false))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(third))
        .andExpect(jsonPath("$.items[0].author.nickname").value("무서운 모기"))
        .andExpect(jsonPath("$.items[0].author.email").doesNotExist())
        .andExpect(jsonPath("$.hasNext").value(true));

    mockMvc
        .perform(
            get("/api/v1/community/members/{id}/posts", writerId)
                .cookie(viewer)
                .param("size", "2")
                .param("page", "1"))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(first))
        .andExpect(jsonPath("$.items[0].likedByMe").value(true))
        .andExpect(jsonPath("$.hasNext").value(false));
  }

  @Test
  void hiddenPostsAreExcluded() throws Exception {
    long hidden = createPost(writer, "숨긴 글");
    createPost(writer, "보이는 글");
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        hidden);

    mockMvc
        .perform(get("/api/v1/community/members/{id}/posts", writerId).cookie(viewer))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].title").value("보이는 글"));
  }

  @Test
  void blockedMemberShowsEmptyListWithBlockedFlag() throws Exception {
    createPost(writer, "차단될 사람의 글");
    send(post("/api/v1/community/blocks"), viewer, "{\"memberId\":%d}".formatted(writerId))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/v1/community/members/{id}/posts", writerId).cookie(viewer))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.blocked").value(true))
        .andExpect(jsonPath("$.member.nickname").value("무서운 모기"))
        .andExpect(jsonPath("$.items.length()").value(0))
        .andExpect(jsonPath("$.hasNext").value(false));
  }

  @Test
  void missingOrWithdrawnMemberIsNotFoundAndGuestNeedsLogin() throws Exception {
    mockMvc
        .perform(get("/api/v1/community/members/{id}/posts", 987654).cookie(viewer))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("MEMBER_NOT_FOUND"));

    jdbcTemplate.update(
        "UPDATE app_member SET status = 'WITHDRAWN', deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        writerId);
    mockMvc
        .perform(get("/api/v1/community/members/{id}/posts", writerId).cookie(viewer))
        .andExpect(status().isNotFound());

    mockMvc
        .perform(get("/api/v1/community/members/{id}/posts", writerId))
        .andExpect(status().isUnauthorized());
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

  private ResultActions send(MockHttpServletRequestBuilder request, Cookie session)
      throws Exception {
    return send(request, session, null);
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
