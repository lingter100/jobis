package com.jobis.api.inquiry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.admin.account.AdminAccountService;
import com.jobis.api.posting.PostingCatalog;
import com.jobis.api.posting.PostingCatalogUnavailableException;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

/** 관리자 문의 목록·답변·상태 변경·감사 로그와 자동 종료·보관 기간 삭제 (WF-ADM-09, ADR-0073). */
@SpringBootTest
@AutoConfigureMockMvc
class AdminInquiryIntegrationTest {

  private static final String ADMIN_EMAIL = "admin@jobis.test";
  private static final String ADMIN_INITIAL = "initial-admin1!";
  private static final String ADMIN_PASSWORD = "changed-admin2@";
  private static final byte[] PNG = {
    (byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n', 0, 0, 0, 13
  };

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired DataSource dataSource;
  @Autowired AdminAccountService accountService;
  @Autowired InquiryCleanupService cleanupService;
  @MockitoBean InquiryAnswerMailer answerMailer;
  @MockitoBean PostingCatalog catalog;

  private Cookie admin;
  private Cookie user;

  @BeforeEach
  void setUp() throws Exception {
    // 알림 목록이 공고 즐겨찾기 표(다른 테스트가 다른 칼럼으로 만들 수 있음)를 읽지 않게 공고 서버를 사용할 수 없는 상태로 둔다.
    // 문의 답변 알림은 공고 상태와 상관없이 그대로 보여야 한다.
    when(catalog.all()).thenThrow(new PostingCatalogUnavailableException());
    new ResourceDatabasePopulator(
            new ClassPathResource("admin-test-schema.sql"),
            new ClassPathResource("inquiry-notification-test-schema.sql"))
        .execute(dataSource);
    cleanDatabase();
    admin = readyAdmin();
    user = signup("user@example.com", "문의회원");
  }

  @AfterEach
  void cleanDatabase() {
    for (String table :
        List.of(
            "notification",
            "inquiry_attachment",
            "inquiry_message",
            "inquiry",
            "admin_audit_log",
            "member_session",
            "member_oauth_identity",
            "member_credential",
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
  }

  @Test
  void adminListsFiltersAndAnswersIntoConversation() throws Exception {
    long service = submitInquiry("SERVICE");
    long bug = submitInquiry("BUG_REPORT");

    mockMvc
        .perform(get("/api/v1/admin/inquiries").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].id").value(bug))
        .andExpect(jsonPath("$.items[0].replyEmail").value("user@example.com"));
    mockMvc
        .perform(get("/api/v1/admin/inquiries?type=BUG_REPORT").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(bug));

    String requestId = UUID.randomUUID().toString();
    MvcResult answered =
        mockMvc
            .perform(
                answer(service, requestId, "확인해 볼게요.", new MockMultipartFile("attachments", "guide.png", "image/png", PNG)))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.authorType").value("ADMIN"))
            .andExpect(jsonPath("$.attachments.length()").value(1))
            .andReturn();
    long messageId = id(answered);
    mockMvc
        .perform(answer(service, requestId, "다시 보낸 답변"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(messageId));

    mockMvc
        .perform(get("/api/v1/admin/inquiries?status=ANSWERED").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(service));
    mockMvc
        .perform(get("/api/v1/admin/inquiries/" + service).cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.content").value("문의 내용"))
        .andExpect(jsonPath("$.messages[0].authorNickname").value("admin"))
        .andExpect(jsonPath("$.answeredAt").isNotEmpty());
    mockMvc
        .perform(get("/api/v1/inquiries/" + service).cookie(user))
        .andExpect(jsonPath("$.status").value("ANSWERED"))
        .andExpect(jsonPath("$.messages[0].authorType").value("ADMIN"))
        .andExpect(jsonPath("$.messages[0].body").value("확인해 볼게요."))
        .andExpect(jsonPath("$.messages[0].authorNickname").doesNotExist())
        .andExpect(jsonPath("$.messages[0].attachments.length()").value(1));

    List<Map<String, Object>> audits = audits("INQUIRY_ANSWER");
    assertThat(audits).hasSize(1);
    assertThat(audits.get(0).get("target_id")).isEqualTo(Long.toString(service));
    assertThat(audits.get(0).get("detail_json").toString())
        .contains("\"length\"", "\"attachments\":1")
        .doesNotContain("확인해 볼게요");

    Timestamp firstAnswer = timestamp("answered_at", service);
    Thread.sleep(5);
    mockMvc
        .perform(followUp(service, "추가로 궁금해요."))
        .andExpect(status().isCreated());
    mockMvc
        .perform(get("/api/v1/admin/inquiries?status=RECEIVED").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(2));
    mockMvc
        .perform(answer(service, UUID.randomUUID().toString(), "두 번째 답변"))
        .andExpect(status().isCreated());
    assertThat(timestamp("answered_at", service)).isEqualTo(firstAnswer);
    assertThat(timestamp("last_answered_at", service)).isAfter(firstAnswer);
    mockMvc
        .perform(get("/api/v1/inquiries/" + service).cookie(user))
        .andExpect(jsonPath("$.messages.length()").value(3))
        .andExpect(jsonPath("$.messages[1].authorType").value("USER"))
        .andExpect(jsonPath("$.messages[2].body").value("두 번째 답변"));
  }

  @Test
  void answerNotifiesUserAndMailsOnlyWhenEmailWasGiven() throws Exception {
    Long withEmail = submitInquiry("SERVICE");
    Long withoutEmail = submitInquiry("SERVICE", "");

    mockMvc
        .perform(get("/api/v1/admin/inquiries/" + withoutEmail).cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.replyEmail").doesNotExist());

    String requestId = UUID.randomUUID().toString();
    mockMvc.perform(answer(withEmail, requestId, "비밀 답변 본문")).andExpect(status().isCreated());
    mockMvc.perform(answer(withEmail, requestId, "비밀 답변 본문")).andExpect(status().isOk());
    mockMvc
        .perform(answer(withoutEmail, UUID.randomUUID().toString(), "다른 답변"))
        .andExpect(status().isCreated());

    // 재전송은 다시 알리지 않는다.
    assertThat(notificationCount(withEmail)).isEqualTo(1);
    assertThat(notificationCount(withoutEmail)).isEqualTo(1);
    assertThat(
            jdbc.queryForList(
                "SELECT title, message FROM notification WHERE notification_type = 'INQUIRY_ANSWERED'"))
        .allSatisfy(
            row ->
                assertThat(row.values().toString())
                    .doesNotContain("비밀 답변 본문", "다른 답변"));
    verify(answerMailer, times(1)).sendAnswered(eq("user@example.com"), anyString(), eq(withEmail));
    verify(answerMailer, never()).sendAnswered(any(), any(), eq(withoutEmail));

    mockMvc
        .perform(get("/api/v1/notifications?limit=10").cookie(user))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[*].type", everyItem(is("INQUIRY_ANSWERED"))))
        .andExpect(
            jsonPath(
                "$.items[*].inquiryId",
                containsInAnyOrder(withEmail.intValue(), withoutEmail.intValue())))
        .andExpect(jsonPath("$.items[0].postingId").doesNotExist())
        .andExpect(jsonPath("$.items[0].targetStatus").doesNotExist());
  }

  @Test
  void openInquiriesOfWithdrawnMembersAreClosedThenDeletedAfterRetention() throws Exception {
    long open = submitInquiry("SERVICE");
    long answered = submitInquiry("SERVICE");
    mockMvc
        .perform(answer(answered, UUID.randomUUID().toString(), "답변"))
        .andExpect(status().isCreated());
    Cookie other = signup("other@example.com", "다른회원");
    long othersOpen = submitInquiryBy(other);
    jdbc.update(
        "UPDATE app_member SET status = 'WITHDRAWN', deleted_at = CURRENT_TIMESTAMP "
            + "WHERE email = 'user@example.com'");

    Instant now = Instant.now();
    InquiryCleanupService.Result result = cleanupService.run(now);
    assertThat(result.withdrawnClosed()).isEqualTo(2);
    assertThat(statusOf(open)).isEqualTo("CLOSED");
    assertThat(statusOf(answered)).isEqualTo("CLOSED");
    assertThat(
            jdbc.queryForObject(
                "SELECT closed_reason FROM inquiry WHERE id = ?", String.class, open))
        .isEqualTo("회원 탈퇴");
    assertThat(statusOf(othersOpen)).isEqualTo("RECEIVED");

    // 탈퇴해도 바로 지우지 않고 종료 후 보관 기간(30일)이 지나야 지운다.
    assertThat(count("inquiry", open)).isEqualTo(1);
    cleanupService.run(now.plus(Duration.ofDays(29)));
    assertThat(count("inquiry", open)).isEqualTo(1);
    cleanupService.run(now.plus(Duration.ofDays(31)));
    assertThat(count("inquiry", open)).isZero();
    assertThat(count("inquiry", answered)).isZero();
    assertThat(count("inquiry", othersOpen)).isEqualTo(1);
  }

  @Test
  void answeringWithdrawnMembersInquirySendsNoNotificationOrMail() throws Exception {
    long inquiry = submitInquiry("SERVICE");
    jdbc.update(
        "UPDATE app_member SET status = 'WITHDRAWN', deleted_at = CURRENT_TIMESTAMP "
            + "WHERE email = 'user@example.com'");

    mockMvc
        .perform(answer(inquiry, UUID.randomUUID().toString(), "답변"))
        .andExpect(status().isCreated());

    assertThat(notificationCount(inquiry)).isZero();
    verify(answerMailer, never()).sendAnswered(any(), any(), any());
  }

  @Test
  void cleanupAlsoDeletesAnswerNotificationsOfDeletedInquiries() throws Exception {
    long expired = submitInquiry("SERVICE");
    long kept = submitInquiry("SERVICE");
    mockMvc.perform(answer(expired, UUID.randomUUID().toString(), "답변")).andExpect(status().isCreated());
    mockMvc.perform(answer(kept, UUID.randomUUID().toString(), "답변")).andExpect(status().isCreated());
    Instant now = Instant.now();
    closedAt(expired, now.minus(Duration.ofDays(31)));

    cleanupService.run(now);

    assertThat(count("inquiry", expired)).isZero();
    assertThat(notificationCount(expired)).isZero();
    assertThat(notificationCount(kept)).isEqualTo(1);
  }

  @Test
  void statusChangesFollowRulesAndAreAudited() throws Exception {
    long id = submitInquiry("ACCOUNT");
    mockMvc
        .perform(changeStatus(id, "IN_PROGRESS", null))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("IN_PROGRESS"));
    mockMvc
        .perform(changeStatus(id, "ANSWERED", null))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.status").exists());
    mockMvc
        .perform(changeStatus(id, "RECEIVED", null))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("RECEIVED"));
    mockMvc
        .perform(changeStatus(id, "CLOSED", " "))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.reason").exists());
    mockMvc
        .perform(changeStatus(id, "CLOSED", "중복 문의"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("CLOSED"))
        .andExpect(jsonPath("$.closedAt").isNotEmpty());

    mockMvc
        .perform(changeStatus(id, "RECEIVED", null))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("INQUIRY_CLOSED"));
    mockMvc
        .perform(answer(id, UUID.randomUUID().toString(), "늦은 답변"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("INQUIRY_CLOSED"));

    List<Map<String, Object>> audits = audits("INQUIRY_STATUS");
    assertThat(audits).hasSize(3);
    assertThat(audits.get(2).get("reason")).isEqualTo("중복 문의");
    assertThat(audits.get(2).get("detail_json").toString()).contains("RECEIVED", "CLOSED");
    assertThat(jdbc.queryForObject("SELECT closed_reason FROM inquiry WHERE id = ?", String.class, id))
        .isEqualTo("중복 문의");

    long answeredId = submitInquiry("OTHER");
    mockMvc
        .perform(answer(answeredId, UUID.randomUUID().toString(), "답변"))
        .andExpect(status().isCreated());
    mockMvc
        .perform(changeStatus(answeredId, "IN_PROGRESS", null))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("INVALID_STATUS_CHANGE"));
  }

  @Test
  void cleanupAutoClosesIdleInquiriesAndDeletesExpiredOnes() throws Exception {
    Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
    long stillWaiting = submitInquiry("SERVICE");
    long idle = submitInquiry("SERVICE");
    long recentlyClosed = submitInquiry("SERVICE");
    long expired = submitInquiry("SERVICE");
    mockMvc.perform(followUpWithImage(expired)).andExpect(status().isCreated());

    answeredAt(stillWaiting, now.minus(Duration.ofDays(6)));
    answeredAt(idle, now.minus(Duration.ofDays(8)));
    closedAt(recentlyClosed, now.minus(Duration.ofDays(29)));
    closedAt(expired, now.minus(Duration.ofDays(31)));

    InquiryCleanupService.Result result = cleanupService.run(now);

    assertThat(result.autoClosed()).isEqualTo(1);
    assertThat(result.deleted()).isEqualTo(1);
    assertThat(statusOf(stillWaiting)).isEqualTo("ANSWERED");
    assertThat(statusOf(idle)).isEqualTo("CLOSED");
    assertThat(jdbc.queryForObject("SELECT closed_reason FROM inquiry WHERE id = ?", String.class, idle))
        .isEqualTo("자동 종료");
    assertThat(timestamp("closed_at", idle)).isNotNull();
    assertThat(statusOf(recentlyClosed)).isEqualTo("CLOSED");
    assertThat(count("inquiry", expired)).isZero();
    assertThat(count("inquiry_message", expired)).isZero();
    assertThat(count("inquiry_attachment", expired)).isZero();
    assertThat(audits("INQUIRY_STATUS")).isEmpty();
  }

  @Test
  void adminInquiryApiIsProtected() throws Exception {
    mockMvc.perform(get("/api/v1/admin/inquiries")).andExpect(status().isUnauthorized());
    mockMvc.perform(get("/api/v1/admin/inquiries").cookie(user)).andExpect(status().isForbidden());
    mockMvc
        .perform(get("/api/v1/admin/inquiries/999999").cookie(admin))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("INQUIRY_NOT_FOUND"));
  }

  private long submitInquiry(String type) throws Exception {
    return submitInquiry(type, "user@example.com");
  }

  /** 답변 받을 이메일은 선택이다. 빈 문자열이면 적지 않은 문의다. */
  private long submitInquiry(String type, String replyEmail) throws Exception {
    return submitInquiry(type, replyEmail, user);
  }

  private long submitInquiryBy(Cookie session) throws Exception {
    return submitInquiry("SERVICE", "", session);
  }

  private long submitInquiry(String type, String replyEmail, Cookie session) throws Exception {
    String json =
        """
        {"clientRequestId":"%s","type":"%s","content":"문의 내용","replyEmail":"%s",
         "privacyAgreed":true}
        """
            .formatted(UUID.randomUUID(), type, replyEmail);
    MockMultipartHttpServletRequestBuilder request =
        withCsrf(
            multipart("/api/v1/inquiries")
                .file(jsonPart("inquiry", json))
                .file(new MockMultipartFile("attachments", "first.png", "image/png", PNG)),
            session);
    return id(mockMvc.perform(request).andExpect(status().isCreated()).andReturn());
  }

  private MockMultipartHttpServletRequestBuilder answer(
      long inquiryId, String requestId, String body, MockMultipartFile... files) throws Exception {
    MockMultipartHttpServletRequestBuilder request =
        multipart("/api/v1/admin/inquiries/" + inquiryId + "/messages")
            .file(jsonPart("message", messageJson(requestId, body)));
    for (MockMultipartFile file : files) {
      request.file(file);
    }
    return withCsrf(request, admin);
  }

  private MockMultipartHttpServletRequestBuilder followUp(long inquiryId, String body)
      throws Exception {
    return withCsrf(
        multipart("/api/v1/inquiries/" + inquiryId + "/messages")
            .file(jsonPart("message", messageJson(UUID.randomUUID().toString(), body))),
        user);
  }

  private MockMultipartHttpServletRequestBuilder followUpWithImage(long inquiryId)
      throws Exception {
    return withCsrf(
        multipart("/api/v1/inquiries/" + inquiryId + "/messages")
            .file(jsonPart("message", messageJson(UUID.randomUUID().toString(), "추가 질문")))
            .file(new MockMultipartFile("attachments", "more.png", "image/png", PNG)),
        user);
  }

  private MockHttpServletRequestBuilder changeStatus(long inquiryId, String status, String reason)
      throws Exception {
    String json =
        reason == null
            ? "{\"status\":\"%s\"}".formatted(status)
            : "{\"status\":\"%s\",\"reason\":\"%s\"}".formatted(status, reason);
    return withCsrf(
        put("/api/v1/admin/inquiries/" + inquiryId + "/status")
            .contentType(MediaType.APPLICATION_JSON)
            .content(json),
        admin);
  }

  private <T extends AbstractMockHttpServletRequestBuilder<T>> T withCsrf(T request, Cookie session)
      throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    String token = JsonPath.read(csrf.getResponse().getContentAsString(), "$.token");
    request.cookie(csrf.getResponse().getCookie("XSRF-TOKEN")).header("X-XSRF-TOKEN", token);
    if (session != null) {
      request.cookie(session);
    }
    return request;
  }

  private static MockMultipartFile jsonPart(String name, String json) {
    return new MockMultipartFile(
        name, "", MediaType.APPLICATION_JSON_VALUE, json.getBytes(StandardCharsets.UTF_8));
  }

  private static String messageJson(String requestId, String body) {
    return "{\"clientRequestId\":\"%s\",\"body\":\"%s\"}".formatted(requestId, body);
  }

  private void answeredAt(long id, Instant at) {
    jdbc.update(
        "UPDATE inquiry SET status = 'ANSWERED', answered_at = ?, last_answered_at = ? WHERE id = ?",
        Timestamp.from(at),
        Timestamp.from(at),
        id);
  }

  private void closedAt(long id, Instant at) {
    jdbc.update(
        "UPDATE inquiry SET status = 'CLOSED', closed_at = ?, closed_reason = '테스트' WHERE id = ?",
        Timestamp.from(at),
        id);
  }

  private String statusOf(long id) {
    return jdbc.queryForObject("SELECT status FROM inquiry WHERE id = ?", String.class, id);
  }

  private Timestamp timestamp(String column, long id) {
    return jdbc.queryForObject(
        "SELECT " + column + " FROM inquiry WHERE id = ?", Timestamp.class, id);
  }

  private long notificationCount(long inquiryId) {
    return jdbc.queryForObject(
        "SELECT COUNT(*) FROM notification WHERE notification_type = 'INQUIRY_ANSWERED' "
            + "AND inquiry_id = ?",
        Long.class,
        inquiryId);
  }

  private long count(String table, long inquiryId) {
    String column = "inquiry".equals(table) ? "id" : "inquiry_id";
    return jdbc.queryForObject(
        "SELECT COUNT(*) FROM " + table + " WHERE " + column + " = ?", Long.class, inquiryId);
  }

  private List<Map<String, Object>> audits(String action) {
    return jdbc.queryForList(
        "SELECT target_id, reason, detail_json FROM admin_audit_log WHERE action = ? ORDER BY id",
        action);
  }

  private long id(MvcResult result) throws Exception {
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private Cookie readyAdmin() throws Exception {
    assertThat(accountService.bootstrap(ADMIN_EMAIL, ADMIN_INITIAL)).isTrue();
    Cookie session =
        mockMvc
            .perform(
                withCsrf(
                    post("/api/v1/admin/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(
                            "{\"email\":\"%s\",\"password\":\"%s\"}"
                                .formatted(ADMIN_EMAIL, ADMIN_INITIAL)),
                    null))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getCookie("JOBIS_SESSION");
    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/admin/auth/password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        "{\"currentPassword\":\"%s\",\"newPassword\":\"%s\"}"
                            .formatted(ADMIN_INITIAL, ADMIN_PASSWORD)),
                session))
        .andExpect(status().isNoContent());
    return session;
  }

  private Cookie signup(String email, String nickname) throws Exception {
    return mockMvc
        .perform(
            withCsrf(
                post("/api/v1/auth/signup")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"email":"%s","password":"safe-password1!","nickname":"%s",
                         "termsAgreed":true,"privacyAgreed":true}
                        """
                            .formatted(email, nickname)),
                null))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getCookie("JOBIS_SESSION");
  }
}
