package com.jobis.api.community;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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

/** 스토리 3: 글 상세(조회 수), 댓글, 투표 참여·결과, 좋아요 */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityInteractionIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie author;
  private Cookie reader;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    author = signup("author@example.com", "글쓴 고양이");
    reader = signup("reader@example.com", "읽는 펭귄");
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
  void detailCountsViewOncePerDay() throws Exception {
    long postId = createNormalPost("합격 메일 회신 기한을 놓쳤어요", "줄바꿈\n있는 본문");

    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId).cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.title").value("합격 메일 회신 기한을 놓쳤어요"))
        .andExpect(jsonPath("$.body").value("줄바꿈\n있는 본문"))
        .andExpect(jsonPath("$.author.nickname").value("글쓴 고양이"))
        .andExpect(jsonPath("$.author.email").doesNotExist())
        .andExpect(jsonPath("$.viewCount").value(1))
        .andExpect(jsonPath("$.likedByMe").value(false))
        .andExpect(jsonPath("$.poll").doesNotExist());

    // 같은 회원이 같은 날 다시 열어도 조회 수는 그대로다 (S15P31B103-288). 날짜 경계는 CommunityPostViewIntegrationTest에서 본다.
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId).cookie(reader))
        .andExpect(jsonPath("$.viewCount").value(1));

    mockMvc
        .perform(get("/api/v1/community/posts").cookie(reader).param("sort", "VIEWS"))
        .andExpect(jsonPath("$.items[0].viewCount").value(1));
  }

  @Test
  void detailOfMissingOrHiddenPostIsNotFoundAndGuestNeedsLogin() throws Exception {
    long postId = createNormalPost("숨길 글", "본문");
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        postId);

    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId).cookie(reader))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("POST_NOT_FOUND"));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", 987654).cookie(reader))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", postId))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void commentsAreCreatedListedOldestFirstAndCounted() throws Exception {
    long postId = createNormalPost("댓글 받을 글", "본문");

    send(post("/api/v1/community/posts/{id}/comments", postId), reader, "{\"body\":\"  첫 댓글  \"}")
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.id").isNumber())
        .andExpect(jsonPath("$.body").value("첫 댓글"))
        .andExpect(jsonPath("$.author.nickname").value("읽는 펭귄"));
    send(post("/api/v1/community/posts/{id}/comments", postId), author, "{\"body\":\"둘째 댓글\"}")
        .andExpect(status().isCreated());

    mockMvc
        .perform(
            get("/api/v1/community/posts/{id}/comments", postId).cookie(reader).param("size", "1"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].body").value("첫 댓글"))
        .andExpect(jsonPath("$.hasNext").value(true));
    mockMvc
        .perform(
            get("/api/v1/community/posts/{id}/comments", postId)
                .cookie(reader)
                .param("size", "1")
                .param("page", "1"))
        .andExpect(jsonPath("$.items[0].body").value("둘째 댓글"))
        .andExpect(jsonPath("$.hasNext").value(false));

    mockMvc
        .perform(get("/api/v1/community/posts").cookie(reader).param("sort", "COMMENTS"))
        .andExpect(jsonPath("$.items[0].commentCount").value(2));
  }

  @Test
  void commentBodyIsValidated() throws Exception {
    long postId = createNormalPost("댓글 받을 글", "본문");

    send(post("/api/v1/community/posts/{id}/comments", postId), reader, "{\"body\":\"   \"}")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.body").exists());
    send(
            post("/api/v1/community/posts/{id}/comments", postId),
            reader,
            "{\"body\":\"%s\"}".formatted("가".repeat(1001)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.body").exists());
    send(post("/api/v1/community/posts/{id}/comments", 987654), reader, "{\"body\":\"댓글\"}")
        .andExpect(status().isNotFound());
  }

  @Test
  void pollResultIsHiddenUntilVotedAndVotingTwiceIsRejected() throws Exception {
    long pollId = createPoll("서류 광탈 vs 최종 불합", "서류 광탈", "최종 불합");
    MvcResult before =
        mockMvc
            .perform(get("/api/v1/community/posts/{id}", pollId).cookie(reader))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.type").value("POLL"))
            .andExpect(jsonPath("$.poll.options.length()").value(2))
            .andExpect(jsonPath("$.poll.options[0].label").value("서류 광탈"))
            .andExpect(jsonPath("$.poll.options[0].voteCount").doesNotExist())
            .andExpect(jsonPath("$.poll.myOptionId").doesNotExist())
            .andExpect(jsonPath("$.poll.totalVotes").doesNotExist())
            .andReturn();
    Number secondOption =
        JsonPath.read(before.getResponse().getContentAsString(), "$.poll.options[1].id");

    vote(pollId, reader, secondOption.longValue())
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.myOptionId").value(secondOption.longValue()))
        .andExpect(jsonPath("$.totalVotes").value(1))
        .andExpect(jsonPath("$.options[0].voteCount").value(0))
        .andExpect(jsonPath("$.options[1].voteCount").value(1));

    vote(pollId, reader, secondOption.longValue())
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ALREADY_VOTED"));

    mockMvc
        .perform(get("/api/v1/community/posts/{id}/poll", pollId).cookie(reader))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.totalVotes").value(1));
    // 투표하지 않은 사람에게는 여전히 결과가 비어 있다.
    mockMvc
        .perform(get("/api/v1/community/posts/{id}/poll", pollId).cookie(author))
        .andExpect(jsonPath("$.totalVotes").doesNotExist());
  }

  @Test
  void voteRejectsForeignOptionAndNormalPost() throws Exception {
    long pollId = createPoll("질문 1", "가", "나");
    long otherPollId = createPoll("질문 2", "다", "라");
    MvcResult other =
        mockMvc
            .perform(get("/api/v1/community/posts/{id}/poll", otherPollId).cookie(reader))
            .andReturn();
    Number foreignOption =
        JsonPath.read(other.getResponse().getContentAsString(), "$.options[0].id");
    long normalId = createNormalPost("일반 글", "본문");

    vote(pollId, reader, foreignOption.longValue())
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.optionId").exists());
    vote(normalId, reader, foreignOption.longValue())
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("NOT_A_POLL"));
  }

  @Test
  void likeIsIdempotentAndDrivesPopularSort() throws Exception {
    long liked = createNormalPost("좋아요 받을 글", "본문");
    createNormalPost("나중에 쓴 글", "본문");

    send(post("/api/v1/community/posts/{id}/likes", liked), reader, null)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.liked").value(true))
        .andExpect(jsonPath("$.likeCount").value(1));
    send(post("/api/v1/community/posts/{id}/likes", liked), reader, null)
        .andExpect(jsonPath("$.likeCount").value(1));

    mockMvc
        .perform(get("/api/v1/community/posts").cookie(reader).param("sort", "POPULAR"))
        .andExpect(jsonPath("$.items[0].id").value(liked))
        .andExpect(jsonPath("$.items[0].likedByMe").value(true))
        .andExpect(jsonPath("$.items[1].likedByMe").value(false));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", liked).cookie(reader))
        .andExpect(jsonPath("$.likedByMe").value(true));
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", liked).cookie(author))
        .andExpect(jsonPath("$.likedByMe").value(false));

    send(delete("/api/v1/community/posts/{id}/likes", liked), reader, null)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.liked").value(false))
        .andExpect(jsonPath("$.likeCount").value(0));
    send(delete("/api/v1/community/posts/{id}/likes", liked), reader, null)
        .andExpect(jsonPath("$.likeCount").value(0));
  }

  private long createNormalPost(String title, String body) throws Exception {
    MvcResult result =
        send(
                post("/api/v1/community/posts"),
                author,
                """
                {"type":"NORMAL","title":"%s","body":"%s"}
                """
                    .formatted(title, body.replace("\n", "\\n")))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private long createPoll(String question, String first, String second) throws Exception {
    MvcResult result =
        send(
                post("/api/v1/community/posts"),
                author,
                """
                {"type":"POLL","title":"%s","options":["%s","%s"]}
                """
                    .formatted(question, first, second))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private ResultActions vote(long postId, Cookie session, long optionId) throws Exception {
    return send(
        post("/api/v1/community/posts/{id}/votes", postId),
        session,
        "{\"optionId\":%d}".formatted(optionId));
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
