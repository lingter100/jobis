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

/** 글 검색: 제목·본문·주제, 최신순, 피드와 같은 노출 조건 (S15P31B103-288, WF-CMT-01) */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityPostSearchIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie writer;
  private Cookie reader;
  private long writerId;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    writer = signup("writer@example.com", "쓰는 다람쥐");
    reader = signup("reader@example.com", "찾는 펭귄");
    writerId = memberId("writer@example.com");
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
  void findsTitleBodyAndTopicIgnoringCaseNewestFirst() throws Exception {
    long byTitle = createPost(writer, "Samsung 면접 후기", "본문", null);
    long byBody = createPost(writer, "최종 면접", "어제 samsung 본사에 다녀왔어요", null);
    long byTopic = createPost(writer, "자소서 질문", "본문", "SAMSUNG 전자");
    createPost(writer, "관계없는 글", "본문", "카카오");

    search(reader, "samSUNG")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[0].id").value(byTopic))
        .andExpect(jsonPath("$.items[0].topic.name").value("SAMSUNG 전자"))
        .andExpect(jsonPath("$.items[1].id").value(byBody))
        .andExpect(jsonPath("$.items[2].id").value(byTitle))
        .andExpect(jsonPath("$.items[2].author.nickname").value("쓰는 다람쥐"))
        .andExpect(jsonPath("$.items[2].likedByMe").value(false))
        .andExpect(jsonPath("$.hasNext").value(false))
        .andExpect(jsonPath("$.limited").value(false));
  }

  @Test
  void excludesBlockedHiddenAndAuthorDeletedPostsAndShowsWithdrawnAuthor() throws Exception {
    long visible = createPost(writer, "면접 준비 1", "본문", null);
    long hidden = createPost(writer, "면접 준비 2", "본문", null);
    long removed = createPost(writer, "면접 준비 3", "본문", null);
    Cookie troll = signup("troll@example.com", "시끄러운 까치");
    long trollPost = createPost(troll, "면접 준비 4", "본문", null);
    Cookie leaving = signup("leaving@example.com", "떠나는 두루미");
    long leavingId = memberId("leaving@example.com");
    long withdrawnPost = createPost(leaving, "면접 준비 5", "본문", null);
    Instant now = Instant.now();
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?", Timestamp.from(now), hidden);
    jdbcTemplate.update(
        "UPDATE community_post SET author_deleted_at = ? WHERE id = ?",
        Timestamp.from(now),
        removed);
    long trollId = memberId("troll@example.com");
    send(post("/api/v1/community/blocks"), reader, "{\"memberId\":%d}".formatted(trollId))
        .andExpect(status().isOk());
    // 계정 탈퇴 서비스와 같은 상태로 바꾼다 (닉네임·이메일 비식별화, WITHDRAWN).
    jdbcTemplate.update(
        "UPDATE app_member SET status = 'WITHDRAWN', nickname = ?, email = ?, deleted_at = ?"
            + " WHERE id = ?",
        "탈퇴회원" + leavingId,
        "withdrawn+" + leavingId + "@deleted.invalid",
        Timestamp.from(now),
        leavingId);

    search(reader, "면접 준비")
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(withdrawnPost))
        .andExpect(jsonPath("$.items[0].author.memberId").doesNotExist())
        .andExpect(jsonPath("$.items[0].author.nickname").value("탈퇴한 사용자"))
        .andExpect(jsonPath("$.items[0].author.withdrawn").value(true))
        .andExpect(jsonPath("$.items[1].id").value(visible));
    // 차단은 차단한 사람에게만 적용된다.
    search(writer, "면접 준비")
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[1].id").value(trollPost));
  }

  @Test
  void likeWildcardsAreSearchedLiterally() throws Exception {
    long percent = createPost(writer, "합격률 100% 후기", "본문", null);
    createPost(writer, "합격률 1000 후기", "본문", null);
    long underscore = createPost(writer, "코드 a_b 질문", "본문", null);
    createPost(writer, "코드 axb 질문", "본문", null);

    search(reader, "100%")
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(percent));
    search(reader, "a_b")
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(underscore));
  }

  @Test
  void queryIsTrimmedCollapsedAndLimitedToTwoToFiftyCharacters() throws Exception {
    long postId = createPost(writer, "면접 후기 모음", "본문", null);

    search(reader, "  면접    후기 ")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].id").value(postId));
    search(reader, " 면 ")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.details.q").exists());
    search(reader, "가".repeat(51))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.q").exists());
    search(reader, "가".repeat(50)).andExpect(status().isOk());
    mockMvc
        .perform(get("/api/v1/community/posts/search").param("q", "면접"))
        .andExpect(status().isUnauthorized());
  }

  /** 띄어쓰기 무시 (EXP-0178): 공백을 지우고 비교한다. */
  @Test
  void spacingIsIgnoredOnBothSides() throws Exception {
    long spaced = createPost(writer, "면접 후기 모음", "본문", null);
    long joined = createPost(writer, "면접후기 공유", "본문", null);
    long topic = createPost(writer, "첫 문장 고민", "본문", "자기 소개서");

    search(reader, "면접후기")
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(joined))
        .andExpect(jsonPath("$.items[1].id").value(spaced))
        .andExpect(jsonPath("$.alternateQuery").doesNotExist());
    search(reader, "면접 후기").andExpect(jsonPath("$.items.length()").value(2));
    search(reader, "자기소개서")
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(topic));
  }

  /** 자판 변환 (EXP-0178): 영문 자판으로 친 한글과 한글 자판으로 친 영문도 찾고, 바꾼 검색어를 알려 준다. */
  @Test
  void keyboardLayoutMistakesAreAlsoSearched() throws Exception {
    long apple = createPost(writer, "사과 농장 면접", "본문", null);
    long java = createPost(writer, "Java 스터디 모집", "본문", null);
    long hiddenApple = createPost(writer, "사과 숨긴 글", "본문", null);
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        hiddenApple);

    search(reader, "tkrhk")
        .andExpect(jsonPath("$.alternateQuery").value("사과"))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(apple));
    search(reader, "ㅓㅁㅍㅁ")
        .andExpect(jsonPath("$.alternateQuery").value("java"))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(java));
    // 완성된 한글 단어는 바꾸지 않는다.
    search(reader, "사과")
        .andExpect(jsonPath("$.alternateQuery").doesNotExist())
        .andExpect(jsonPath("$.items.length()").value(1));
  }

  /** 주제 제안 (EXP-0178): 결과가 없을 때만 자모 편집 거리가 가까운 주제를 준다. */
  @Test
  void similarTopicsAreSuggestedOnlyWhenNothingIsFound() throws Exception {
    createPost(writer, "최종 합격", "본문", "삼성전자");
    long hidden = createPost(writer, "숨긴 글", "본문", "삼성증권");
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        hidden);

    search(reader, "삼성잔자")
        .andExpect(jsonPath("$.items.length()").value(0))
        .andExpect(jsonPath("$.suggestions.length()").value(1))
        .andExpect(jsonPath("$.suggestions[0].name").value("삼성전자"))
        .andExpect(jsonPath("$.suggestions[0].id").isNumber());
    search(reader, "삼성전자").andExpect(jsonPath("$.suggestions.length()").value(0));
    // 보이는 글이 없는 주제(삼성증권)는 제안하지 않는다.
    search(reader, "삼성증건").andExpect(jsonPath("$.suggestions.length()").value(0));
  }

  @Test
  void resultsArePaged() throws Exception {
    long first = createPost(writer, "스터디 모집 1", "본문", null);
    long second = createPost(writer, "스터디 모집 2", "본문", null);
    long third = createPost(writer, "스터디 모집 3", "본문", null);

    mockMvc
        .perform(
            get("/api/v1/community/posts/search")
                .param("q", "스터디")
                .param("size", "2")
                .cookie(reader))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(third))
        .andExpect(jsonPath("$.items[1].id").value(second))
        .andExpect(jsonPath("$.hasNext").value(true));
    mockMvc
        .perform(
            get("/api/v1/community/posts/search")
                .param("q", "스터디")
                .param("size", "2")
                .param("page", "1")
                .cookie(reader))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(first))
        .andExpect(jsonPath("$.hasNext").value(false));
  }

  private ResultActions search(Cookie session, String query) throws Exception {
    return mockMvc.perform(
        get("/api/v1/community/posts/search").param("q", query).cookie(session));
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
