package com.jobis.api.community;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.endsWith;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.posting.PostingCatalog;
import com.jobis.api.posting.PostingCatalogUnavailableException;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** 내 글 댓글 알림 (S15P31B103-291). 공고 목록 서버는 쓰지 않도록 막아 둔다(마감 알림 생성을 건너뛴다). */
@SpringBootTest
@AutoConfigureMockMvc
class CommunityCommentNotificationIntegrationTest {

  private static final String LONG_TITLE =
      "합격 메일 회신 기한을 놓쳤어요 어떻게 해야 할지 모르겠어서 질문 남깁니다";

  private static final String EXPECTED_FIRST_MESSAGE =
      "‘합격 메일 회신 기한을 놓쳤어요 어떻게 해야 할지 모르…’에 새 댓글 1개";

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;
  @MockitoBean PostingCatalog catalog;

  private Cookie writer;
  private Cookie reader;
  private long writerId;

  @BeforeEach
  void setUp() throws Exception {
    when(catalog.all()).thenThrow(new PostingCatalogUnavailableException());
    cleanDatabase();
    writer = signup("writer@example.com", "쓰는 다람쥐");
    reader = signup("reader@example.com", "읽는 펭귄");
    writerId = memberId("writer@example.com");
  }

  @AfterEach
  void cleanDatabase() {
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
  void othersCommentsNotifyAuthorOnceWhileUnread() throws Exception {
    long postId = createPost(writer, LONG_TITLE);
    Cookie other = signup("other@example.com", "다른 수달");

    comment(reader, postId, "저도 궁금해요");
    mockMvc
        .perform(get("/api/v1/notifications").cookie(writer))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.unreadCount").value(1))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].type").value("COMMUNITY_COMMENT"))
        .andExpect(jsonPath("$.items[0].title").value("내 글에 새 댓글이 달렸어요"))
        // 제목은 앞 30자까지만 넣고 댓글 본문·작성자는 넣지 않는다.
        .andExpect(jsonPath("$.items[0].message").value(EXPECTED_FIRST_MESSAGE))
        .andExpect(jsonPath("$.items[0].postId").value(postId))
        .andExpect(jsonPath("$.items[0].targetStatus").value("AVAILABLE"))
        .andExpect(jsonPath("$.items[0].postingId").doesNotExist())
        .andExpect(jsonPath("$.items[0].inquiryId").doesNotExist());

    comment(other, postId, "기한 지나도 연락해 보세요");
    // 글쓴이 본인 댓글은 알림도 개수도 늘리지 않는다.
    comment(writer, postId, "답변 감사합니다");
    mockMvc
        .perform(get("/api/v1/notifications").cookie(writer))
        .andExpect(jsonPath("$.unreadCount").value(1))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].message").value(endsWith("새 댓글 2개")));
    // 댓글을 단 사람에게는 알림이 없다.
    mockMvc
        .perform(get("/api/v1/notifications").cookie(reader))
        .andExpect(jsonPath("$.items.length()").value(0));
  }

  @Test
  void readingStartsANewNotificationForLaterComments() throws Exception {
    long postId = createPost(writer, "짧은 제목");
    comment(reader, postId, "첫 댓글");
    String firstId = onlyNotificationId(writer);
    send(patch("/api/v1/notifications/{id}/read", firstId), writer, null)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.postId").value(postId))
        .andExpect(jsonPath("$.targetStatus").value("AVAILABLE"));

    comment(reader, postId, "둘째 댓글");
    mockMvc
        .perform(get("/api/v1/notifications").cookie(writer))
        .andExpect(jsonPath("$.unreadCount").value(1))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].message").value("‘짧은 제목’에 새 댓글 1개"))
        .andExpect(jsonPath("$.items[0].readAt").doesNotExist())
        .andExpect(jsonPath("$.items[1].id").value(firstId))
        .andExpect(jsonPath("$.items[1].readAt").exists());
  }

  @Test
  void blockedCommentersAndWithdrawnAuthorsGetNoNotification() throws Exception {
    long postId = createPost(writer, "차단 확인");
    Cookie troll = signup("troll@example.com", "시끄러운 까치");
    send(
            post("/api/v1/community/blocks"),
            writer,
            "{\"memberId\":%d}".formatted(memberId("troll@example.com")))
        .andExpect(status().isOk());

    comment(troll, postId, "차단된 사람 댓글");
    assertThat(notificationCount(writerId)).isZero();
    // 차단한 사람의 댓글은 개수에도 들어가지 않는다.
    comment(reader, postId, "보통 댓글");
    mockMvc
        .perform(get("/api/v1/notifications").cookie(writer))
        .andExpect(jsonPath("$.items[0].message").value("‘차단 확인’에 새 댓글 1개"));

    Cookie leaving = signup("leaving@example.com", "떠나는 두루미");
    long leavingId = memberId("leaving@example.com");
    long leavingPost = createPost(leaving, "탈퇴 전에 쓴 글");
    // 계정 탈퇴 서비스와 같은 상태로 바꾼다. 탈퇴한 회원의 글은 남고 댓글을 받을 수 있다.
    jdbcTemplate.update(
        "UPDATE app_member SET status = 'WITHDRAWN', nickname = ?, email = ?, deleted_at = ?"
            + " WHERE id = ?",
        "탈퇴회원" + leavingId,
        "withdrawn+" + leavingId + "@deleted.invalid",
        Timestamp.from(Instant.now()),
        leavingId);
    comment(reader, leavingPost, "탈퇴한 분 글에 댓글");
    assertThat(notificationCount(leavingId)).isZero();
  }

  @Test
  void hiddenOrDeletedPostIsReportedAsDeleted() throws Exception {
    long hidden = createPost(writer, "숨겨질 글");
    long removed = createPost(writer, "지울 글");
    comment(reader, hidden, "댓글");
    comment(reader, removed, "댓글");
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        hidden);
    send(delete("/api/v1/community/posts/{id}", removed), writer, null)
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/api/v1/notifications").cookie(writer))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].targetStatus").value("DELETED"))
        .andExpect(jsonPath("$.items[1].targetStatus").value("DELETED"));
  }

  @Test
  void existingNotificationTypesStillWorkAlongsideCommentNotifications() throws Exception {
    long postId = createPost(writer, "섞인 알림");
    Instant now = Instant.now();
    jdbcTemplate.update(
        "INSERT INTO notification (id, member_id, notification_type, posting_id, deadline_at,"
            + " title, message, created_at)"
            + " VALUES (?, ?, 'FAVORITE_DEADLINE', 'posting-1', ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        writerId,
        Timestamp.from(now.plusSeconds(3600)),
        "즐겨찾기 공고 마감 알림",
        "마감 알림",
        Timestamp.from(now.minusSeconds(120)));
    jdbcTemplate.update(
        "INSERT INTO notification (id, member_id, notification_type, inquiry_id, title, message,"
            + " created_at) VALUES (?, ?, 'INQUIRY_ANSWERED', 7, ?, ?, ?)",
        UUID.randomUUID().toString(),
        writerId,
        "문의에 답변이 등록되었어요",
        "문의 알림",
        Timestamp.from(now.minusSeconds(60)));
    comment(reader, postId, "댓글");

    mockMvc
        .perform(get("/api/v1/notifications").cookie(writer))
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[0].type").value("COMMUNITY_COMMENT"))
        .andExpect(jsonPath("$.items[1].type").value("INQUIRY_ANSWERED"))
        .andExpect(jsonPath("$.items[1].inquiryId").value(7))
        .andExpect(jsonPath("$.items[1].postId").doesNotExist())
        .andExpect(jsonPath("$.items[1].targetStatus").doesNotExist())
        .andExpect(jsonPath("$.items[2].type").value("FAVORITE_DEADLINE"))
        .andExpect(jsonPath("$.items[2].postingId").value("posting-1"))
        .andExpect(jsonPath("$.items[2].postId").doesNotExist())
        // 공고 서버를 막아 두었으므로 마감 알림은 확인 불가로 나온다.
        .andExpect(jsonPath("$.items[2].targetStatus").value("UNAVAILABLE"));
    // 새 종류도 글 ID 없이는 저장할 수 없다 (V52 CHECK).
    assertThatThrownBy(
            () ->
                jdbcTemplate.update(
                    "INSERT INTO notification (id, member_id, notification_type, title, message,"
                        + " created_at) VALUES (?, ?, 'COMMUNITY_COMMENT', 't', 'm', ?)",
                    UUID.randomUUID().toString(),
                    writerId,
                    Timestamp.from(now)))
        .isInstanceOf(DataIntegrityViolationException.class);
  }

  private String onlyNotificationId(Cookie session) throws Exception {
    MvcResult result =
        mockMvc
            .perform(get("/api/v1/notifications").cookie(session))
            .andExpect(jsonPath("$.items.length()").value(1))
            .andReturn();
    return JsonPath.read(result.getResponse().getContentAsString(), "$.items[0].id");
  }

  private long notificationCount(long memberId) {
    return jdbcTemplate.queryForObject(
        "SELECT COUNT(*) FROM notification WHERE member_id = ?", Long.class, memberId);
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

  private void comment(Cookie session, long postId, String body) throws Exception {
    send(
            post("/api/v1/community/posts/{id}/comments", postId),
            session,
            "{\"body\":\"%s\"}".formatted(body))
        .andExpect(status().isCreated());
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
