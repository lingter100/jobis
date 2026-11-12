package com.jobis.api.community;

import static org.assertj.core.api.Assertions.assertThat;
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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** 주제 (WF-CMT-07, 요구사항 5.14.1절) */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityTopicIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie writer;
  private Cookie reader;
  private long writerId;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    writer = signup("writer@example.com", "쓰는 다람쥐");
    reader = signup("reader@example.com", "읽는 펭귄");
    writerId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM app_member WHERE email = ?", Long.class, "writer@example.com");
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
  void sameNameIgnoringSpacesAndCaseBecomesOneTopicShownInResponses() throws Exception {
    long first = createPost(writer, "첫 글", "  삼성   전자 ");
    long second = createPost(reader, "둘째 글", "삼성전자");
    long upper = createPost(reader, "영문 글", "Jobis Tech");
    long lower = createPost(writer, "영문 소문자 글", "jobistech");
    long none = createPost(writer, "주제 없는 글", null);
    long blank = createPost(writer, "빈 주제 글", "   ");

    long topicId = topicIdOf(first);
    assertThat(topicIdOf(second)).isEqualTo(topicId);
    assertThat(topicIdOf(lower)).isEqualTo(topicIdOf(upper));
    assertThat(
            jdbcTemplate.queryForObject("SELECT COUNT(*) FROM community_topic", Long.class))
        .isEqualTo(2L);

    // 표시는 처음 만든 이름(공백 정리 후)을 쓴다.
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", second).cookie(reader))
        .andExpect(jsonPath("$.topic.id").value(topicId))
        .andExpect(jsonPath("$.topic.name").value("삼성 전자"));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", none).cookie(reader))
        .andExpect(jsonPath("$.topic").doesNotExist());
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", blank).cookie(reader))
        .andExpect(jsonPath("$.topic").doesNotExist());
    mockMvc
        .perform(get("/api/v1/community/posts").param("sort", "LATEST").cookie(reader))
        .andExpect(jsonPath("$.items[5].id").value(first))
        .andExpect(jsonPath("$.items[5].topic.name").value("삼성 전자"))
        .andExpect(jsonPath("$.items[1].topic").doesNotExist());
    mockMvc
        .perform(get("/api/v1/community/posts/popular"))
        .andExpect(jsonPath("$.items[?(@.id == %d)].topic.name".formatted(first)).value("삼성 전자"));
    mockMvc
        .perform(get("/api/v1/community/members/{id}/posts", writerId).cookie(reader))
        .andExpect(jsonPath("$.items[?(@.id == %d)].topic.name".formatted(first)).value("삼성 전자"));
  }

  /** 주제별 인기글: 피드 인기글과 같은 48시간·감쇠·차단·숨김·작성자 삭제 조건에 주제만 더한다 (S15P31B103-288). */
  @Test
  void popularPostsCanBeNarrowedToOneTopic() throws Exception {
    long liked = createPost(writer, "많이 좋아한 면접 글", "면접");
    long plain = createPost(writer, "보통 면접 글", "면접");
    long hidden = createPost(writer, "숨긴 면접 글", "면접");
    long removed = createPost(writer, "지운 면접 글", "면접");
    long old = createPost(writer, "오래된 면접 글", "면접");
    long blocked = createPost(reader, "차단될 면접 글", "면접");
    long otherTopic = createPost(writer, "다른 주제 글", "자소서");
    long noTopic = createPost(writer, "주제 없는 글", null);
    long topicId = topicIdOf(liked);
    jdbcTemplate.update(
        "UPDATE community_post SET like_count = 5 WHERE id IN (?, ?, ?)",
        liked,
        otherTopic,
        noTopic);
    Instant now = Instant.now();
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?", Timestamp.from(now), hidden);
    jdbcTemplate.update(
        "UPDATE community_post SET author_deleted_at = ? WHERE id = ?",
        Timestamp.from(now),
        removed);
    jdbcTemplate.update(
        "UPDATE community_post SET created_at = ? WHERE id = ?",
        Timestamp.from(now.minus(Duration.ofHours(49))),
        old);
    Cookie viewer = signup("viewer@example.com", "보는 수달");
    long viewerId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM app_member WHERE email = ?", Long.class, "viewer@example.com");
    long readerId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM app_member WHERE email = ?", Long.class, "reader@example.com");
    jdbcTemplate.update(
        "INSERT INTO community_member_block (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)",
        viewerId,
        readerId,
        Timestamp.from(now));

    mockMvc
        .perform(
            get("/api/v1/community/posts/popular")
                .param("topicId", String.valueOf(topicId))
                .cookie(viewer))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(liked))
        .andExpect(jsonPath("$.items[1].id").value(plain))
        .andExpect(jsonPath("$.items[0].topic.name").value("면접"));
    // 비로그인도 볼 수 있고 차단 조건만 빠진다.
    mockMvc
        .perform(get("/api/v1/community/posts/popular").param("topicId", String.valueOf(topicId)))
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[?(@.id == %d)]".formatted(blocked)).exists());
    // 주제를 주지 않으면 지금처럼 모든 주제의 인기글이다.
    mockMvc
        .perform(get("/api/v1/community/posts/popular").cookie(viewer))
        .andExpect(jsonPath("$.items[?(@.id == %d)]".formatted(otherTopic)).exists())
        .andExpect(jsonPath("$.items[?(@.id == %d)]".formatted(noTopic)).exists());
    mockMvc
        .perform(get("/api/v1/community/posts/popular").param("topicId", "987654"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("TOPIC_NOT_FOUND"));
  }

  @Test
  void invalidTopicNamesAreRejected() throws Exception {
    createPost(writer, "30자 주제", "가".repeat(30));
    sendPost(writer, "31자 주제", "가".repeat(31))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.topicName").exists());
    sendPost(writer, "기호 주제", "삼성<전자>")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.topicName").exists());
    sendPost(writer, "퍼센트 주제", "100%")
        .andExpect(status().isBadRequest());
    createPost(writer, "허용 기호 주제", "R&D · C++ - Node.js");
    assertThat(
            jdbcTemplate.queryForObject("SELECT COUNT(*) FROM community_topic", Long.class))
        .isEqualTo(2L);
  }

  @Test
  void autocompleteOrdersByVisiblePostCount() throws Exception {
    createPost(writer, "전자 1", "삼성전자");
    createPost(reader, "전자 2", "삼성전자");
    long hidden = createPost(writer, "전자 숨김", "삼성전자");
    createPost(writer, "전기 1", "삼성전기");
    long deleted = createPost(writer, "DnC 삭제", "삼성DnC");
    createPost(writer, "다른 주제", "카카오");
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        hidden);
    send(delete("/api/v1/community/posts/{id}", deleted), writer, null)
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/api/v1/community/topics").param("q", "삼성").cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(3))
        .andExpect(jsonPath("$[0].name").value("삼성전자"))
        .andExpect(jsonPath("$[0].postCount").value(2))
        .andExpect(jsonPath("$[1].name").value("삼성전기"))
        .andExpect(jsonPath("$[1].postCount").value(1))
        .andExpect(jsonPath("$[2].name").value("삼성DnC"))
        .andExpect(jsonPath("$[2].postCount").value(0));
    // 공백·대소문자를 무시하고 포함 여부로 찾는다.
    mockMvc
        .perform(get("/api/v1/community/topics").param("q", "성 dn").cookie(reader))
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].name").value("삼성DnC"));
    mockMvc
        .perform(
            get("/api/v1/community/topics").param("q", "삼성").param("limit", "1").cookie(reader))
        .andExpect(jsonPath("$.length()").value(1));
    mockMvc
        .perform(get("/api/v1/community/topics").param("q", " ").cookie(reader))
        .andExpect(jsonPath("$.length()").value(0));
    mockMvc
        .perform(get("/api/v1/community/topics").param("q", "%").cookie(reader))
        .andExpect(jsonPath("$.length()").value(0));
    mockMvc
        .perform(get("/api/v1/community/topics").param("q", "삼성"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void topicPostsApplySortBlockHiddenAndAuthorDeleted() throws Exception {
    Cookie blocked = signup("blocked@example.com", "차단될 너구리");
    long older = createPost(writer, "오래된 글", "면접");
    long newer = createPost(reader, "새 글", "면접");
    long hidden = createPost(writer, "숨긴 글", "면접");
    long deleted = createPost(writer, "지운 글", "면접");
    long blockedPost = createPost(blocked, "차단한 사람 글", "면접");
    createPost(writer, "다른 주제 글", "자소서");
    long topicId = topicIdOf(older);
    long blockedId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM app_member WHERE email = ?", Long.class, "blocked@example.com");
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        hidden);
    send(delete("/api/v1/community/posts/{id}", deleted), writer, null)
        .andExpect(status().isNoContent());
    send(post("/api/v1/community/blocks"), reader, "{\"memberId\":%d}".formatted(blockedId))
        .andExpect(status().is2xxSuccessful());
    jdbcTemplate.update("UPDATE community_post SET like_count = 5 WHERE id = ?", older);

    mockMvc
        .perform(get("/api/v1/community/topics/{id}", topicId).cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("면접"))
        .andExpect(jsonPath("$.postCount").value(3));
    mockMvc
        .perform(
            get("/api/v1/community/topics/{id}/posts", topicId)
                .param("sort", "LATEST")
                .cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(newer))
        .andExpect(jsonPath("$.items[1].id").value(older))
        .andExpect(jsonPath("$.items[0].topic.name").value("면접"))
        .andExpect(jsonPath("$.limited").value(false));
    mockMvc
        .perform(
            get("/api/v1/community/topics/{id}/posts", topicId)
                .param("sort", "POPULAR")
                .cookie(reader))
        .andExpect(jsonPath("$.items[0].id").value(older));
    // 차단하지 않은 회원에게는 차단 대상의 글도 보인다.
    mockMvc
        .perform(
            get("/api/v1/community/topics/{id}/posts", topicId)
                .param("sort", "LATEST")
                .cookie(writer))
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[0].id").value(blockedPost));

    mockMvc
        .perform(get("/api/v1/community/topics/{id}", 987654).cookie(reader))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("TOPIC_NOT_FOUND"));
    mockMvc
        .perform(get("/api/v1/community/topics/{id}/posts", 987654).cookie(reader))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("TOPIC_NOT_FOUND"));
    mockMvc
        .perform(get("/api/v1/community/topics/{id}/posts", topicId))
        .andExpect(status().isUnauthorized());
  }

  private long topicIdOf(long postId) {
    return jdbcTemplate.queryForObject(
        "SELECT topic_id FROM community_post WHERE id = ?", Long.class, postId);
  }

  private long createPost(Cookie session, String title, String topicName) throws Exception {
    MvcResult result =
        sendPost(session, title, topicName).andExpect(status().isCreated()).andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private ResultActions sendPost(Cookie session, String title, String topicName)
      throws Exception {
    String topic = topicName == null ? "" : ",\"topicName\":\"%s\"".formatted(topicName);
    return send(
        post("/api/v1/community/posts"),
        session,
        "{\"type\":\"NORMAL\",\"title\":\"%s\",\"body\":\"본문\"%s}".formatted(title, topic));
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
