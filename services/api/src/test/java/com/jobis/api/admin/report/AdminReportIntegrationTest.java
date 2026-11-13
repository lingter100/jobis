package com.jobis.api.admin.report;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.admin.account.AdminAccountService;
import jakarta.servlet.http.Cookie;
import java.util.List;
import java.util.Map;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** 관리자 신고 묶음 조회와 숨김·복구·이용 정지·조치 없음, 댓글 수와 감사 로그 (WF-ADM-13). */
@SpringBootTest
@AutoConfigureMockMvc
class AdminReportIntegrationTest {

  private static final String ADMIN_EMAIL = "admin@jobis.test";
  private static final String ADMIN_INITIAL = "initial-admin1!";
  private static final String ADMIN_PASSWORD = "changed-admin2@";
  private static final String USER_PASSWORD = "safe-password1!";

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired DataSource dataSource;
  @Autowired AdminAccountService accountService;

  private Cookie admin;
  private Cookie writer;
  private Cookie first;
  private Cookie second;
  private long writerId;

  @BeforeEach
  void setUp() throws Exception {
    new ResourceDatabasePopulator(new ClassPathResource("admin-test-schema.sql"))
        .execute(dataSource);
    cleanDatabase();
    admin = readyAdmin();
    writer = signup("writer@example.com", "글쓴이");
    first = signup("first@example.com", "첫신고자");
    second = signup("second@example.com", "둘째신고자");
    writerId = memberId("writer@example.com");
  }

  @AfterEach
  void cleanDatabase() {
    // 댓글을 쓰면 글쓴이 알림을 남기므로 알림 표가 있어야 한다 (S15P31B103-291).
    new ResourceDatabasePopulator(new ClassPathResource("inquiry-notification-test-schema.sql"))
        .execute(dataSource);
    for (String table :
        List.of(
            "notification",
            "member_sanction",
            "admin_audit_log",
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
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
  }

  @Test
  void listsBundlesByTargetAndStatus() throws Exception {
    long post = createPost("신고될 글");
    long comment = comment(post, "신고될 댓글");
    report(first, "POST", post, "광고").andExpect(status().isCreated());
    report(second, "POST", post, "도배").andExpect(status().isCreated());
    report(first, "COMMENT", comment, "욕설").andExpect(status().isCreated());
    report(first, "MEMBER", writerId, "사칭").andExpect(status().isCreated());

    mockMvc
        .perform(get("/api/v1/admin/reports").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[0].targetType").value("MEMBER"))
        .andExpect(jsonPath("$.items[0].target.summary").value("글쓴이"))
        .andExpect(jsonPath("$.items[2].targetType").value("POST"))
        .andExpect(jsonPath("$.items[2].reportCount").value(2))
        .andExpect(jsonPath("$.items[2].target.summary").value("신고될 글"))
        .andExpect(jsonPath("$.items[2].target.memberId").value(writerId))
        .andExpect(jsonPath("$.items[2].target.memberEmail").value("wr**@example.com"))
        .andExpect(jsonPath("$.items[2].target.hidden").value(false));
    mockMvc
        .perform(get("/api/v1/admin/reports").param("targetType", "COMMENT").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].target.summary").value("신고될 댓글"))
        .andExpect(jsonPath("$.items[0].target.postId").value(post));
    mockMvc
        .perform(get("/api/v1/admin/reports").param("status", "RESOLVED").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(0));

    mockMvc
        .perform(get("/api/v1/admin/reports/POST/" + post).cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.body").value("본문"))
        .andExpect(jsonPath("$.pendingCount").value(2))
        .andExpect(jsonPath("$.reports.length()").value(2))
        .andExpect(jsonPath("$.reports[0].reporterNickname").value("둘째신고자"))
        .andExpect(jsonPath("$.reports[0].reason").value("도배"));
    mockMvc
        .perform(get("/api/v1/admin/reports/POST/999999").cookie(admin))
        .andExpect(status().isNotFound());
  }

  @Test
  void hidingPostResolvesBundleAndRestoreShowsItAgain() throws Exception {
    long post = createPost("숨길 글");
    report(first, "POST", post, "광고").andExpect(status().isCreated());
    report(second, "POST", post, "도배").andExpect(status().isCreated());

    action("POST", post, "hide", "  ").andExpect(status().isBadRequest());
    action("POST", post, "hide", "광고 글")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.target.hidden").value(true))
        .andExpect(jsonPath("$.pendingCount").value(0))
        .andExpect(jsonPath("$.reports[0].status").value("RESOLVED"))
        .andExpect(jsonPath("$.reports[0].handledByNickname").value("admin"))
        .andExpect(jsonPath("$.reports[0].handledAt").isNotEmpty());
    action("POST", post, "hide", "다시").andExpect(status().isConflict());

    mockMvc
        .perform(get("/api/v1/community/posts/{id}", post).cookie(first))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(get("/api/v1/community/posts").param("sort", "LATEST").cookie(first))
        .andExpect(jsonPath("$.items.length()").value(0));
    mockMvc
        .perform(get("/api/v1/admin/reports").param("status", "RESOLVED").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].reportCount").value(2));

    action("POST", post, "restore", "오판").andExpect(status().isOk())
        .andExpect(jsonPath("$.target.hidden").value(false))
        .andExpect(jsonPath("$.reports[0].status").value("RESOLVED"));
    action("POST", post, "restore", "다시").andExpect(status().isConflict());
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", post).cookie(first))
        .andExpect(status().isOk());

    List<Map<String, Object>> hides = audits("REPORT_HIDE");
    assertThat(hides).hasSize(1);
    assertThat(hides.get(0).get("target_type")).isEqualTo("COMMUNITY_POST");
    assertThat(hides.get(0).get("reason")).isEqualTo("광고 글");
    assertThat(hides.get(0).get("detail_json").toString()).contains("\"reports\":2");
    assertThat(audits("REPORT_RESTORE")).hasSize(1);
  }

  @Test
  void hidingCommentChangesCommentCount() throws Exception {
    long post = createPost("댓글 달린 글");
    long comment = comment(post, "나쁜 댓글");
    comment(post, "괜찮은 댓글");
    report(first, "COMMENT", comment, "욕설").andExpect(status().isCreated());
    assertThat(commentCount(post)).isEqualTo(2);

    action("COMMENT", comment, "hide", "욕설").andExpect(status().isOk())
        .andExpect(jsonPath("$.postTitle").value("댓글 달린 글"))
        .andExpect(jsonPath("$.body").value("나쁜 댓글"));
    assertThat(commentCount(post)).isEqualTo(1);
    mockMvc
        .perform(get("/api/v1/community/posts/{id}/comments", post).cookie(first))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].body").value("괜찮은 댓글"));

    action("COMMENT", comment, "restore", "오판").andExpect(status().isOk());
    assertThat(commentCount(post)).isEqualTo(2);
    assertThat(audits("REPORT_HIDE").get(0).get("target_type")).isEqualTo("COMMUNITY_COMMENT");
  }

  @Test
  void memberReportSuspendsMemberAndRejectClosesWithoutAction() throws Exception {
    report(first, "MEMBER", writerId, "사칭").andExpect(status().isCreated());
    action("MEMBER", writerId, "hide", "숨김").andExpect(status().isBadRequest());

    action("MEMBER", writerId, "suspend-member", "사칭 계정")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.target.memberStatus").value("SUSPENDED"))
        .andExpect(jsonPath("$.reports[0].status").value("RESOLVED"));
    login("writer@example.com").andExpect(status().isForbidden());
    assertThat(audits("MEMBER_SUSPEND").get(0).get("detail_json").toString())
        .contains("\"reports\":1");
    action("MEMBER", writerId, "suspend-member", "다시").andExpect(status().isConflict());

    long post = createPostBy(first, "다른 글");
    report(second, "POST", post, "그냥").andExpect(status().isCreated());
    action("POST", post, "reject", "규칙 위반 아님")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.target.hidden").value(false))
        .andExpect(jsonPath("$.reports[0].status").value("REJECTED"));
    action("POST", post, "reject", "다시").andExpect(status().isConflict());
    assertThat(audits("REPORT_REJECT")).hasSize(1);
    mockMvc
        .perform(get("/api/v1/admin/reports").param("status", "REJECTED").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1));
  }

  @Test
  void memberReportWarningClosesReportsWithoutHidingOrSuspending() throws Exception {
    long reported = createPost("신고된 글");
    report(first, "POST", reported, "광고").andExpect(status().isCreated());
    report(first, "MEMBER", writerId, "사칭").andExpect(status().isCreated());

    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/admin/reports/MEMBER/" + writerId + "/suspend-member")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"type\":\"WARNING\",\"reason\":\"주의\"}"),
                admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.target.memberStatus").value("ACTIVE"))
        .andExpect(jsonPath("$.reports[0].status").value("RESOLVED"));
    assertThat(hiddenAt("community_post", reported)).isNull();
    assertThat(audits("MEMBER_WARN").get(0).get("detail_json").toString())
        .contains("\"reports\":1", "WARNING");
    assertThat(audits("MEMBER_SUSPEND")).isEmpty();
    login("writer@example.com").andExpect(status().isOk());
  }

  @Test
  void memberReportCanGivePeriodSuspension() throws Exception {
    report(first, "MEMBER", writerId, "사칭").andExpect(status().isCreated());
    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/admin/reports/MEMBER/" + writerId + "/suspend-member")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"type\":\"SUSPEND_30D\",\"reason\":\"사칭\"}"),
                admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.target.memberStatus").value("SUSPENDED"));
    assertThat(
            jdbc.queryForObject(
                "SELECT sanction_type FROM member_sanction WHERE member_id = ?",
                String.class,
                writerId))
        .isEqualTo("SUSPEND_30D");
    login("writer@example.com")
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ACCOUNT_SUSPENDED"));
  }

  @Test
  void suspendingMemberHidesOnlyTheirReportedContent() throws Exception {
    long reported = createPost("신고된 글");
    long normal = createPost("신고 없는 글");
    long othersPost = createPostBy(first, "다른 사람 글");
    long reportedComment = comment(othersPost, "신고된 댓글");
    long normalComment = comment(othersPost, "신고 없는 댓글");
    report(first, "POST", reported, "광고").andExpect(status().isCreated());
    report(second, "POST", reported, "도배").andExpect(status().isCreated());
    report(second, "COMMENT", reportedComment, "욕설").andExpect(status().isCreated());
    report(second, "POST", othersPost, "그냥").andExpect(status().isCreated());

    // 회원 관리의 이용 정지
    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/admin/members/" + writerId + "/suspend")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"reason\":\"광고 도배\"}"),
                admin))
        .andExpect(status().isOk());

    assertThat(hiddenAt("community_post", reported)).isNotNull();
    assertThat(hiddenAt("community_post", normal)).isNull();
    assertThat(hiddenAt("community_post", othersPost)).isNull();
    assertThat(hiddenAt("community_comment", reportedComment)).isNotNull();
    assertThat(hiddenAt("community_comment", normalComment)).isNull();
    assertThat(commentCount(othersPost)).isEqualTo(1);
    assertThat(reportStatuses("POST", reported)).containsOnly("RESOLVED");
    assertThat(reportStatuses("COMMENT", reportedComment)).containsOnly("RESOLVED");
    assertThat(reportStatuses("POST", othersPost)).containsOnly("RECEIVED");

    List<Map<String, Object>> hides = audits("REPORT_HIDE");
    assertThat(hides).hasSize(2);
    assertThat(hides).allSatisfy(row -> assertThat(row.get("reason")).isEqualTo("이용 정지에 따른 숨김"));
    assertThat(hides.get(0).get("target_type")).isEqualTo("COMMUNITY_POST");
    assertThat(hides.get(0).get("detail_json").toString())
        .contains("\"reports\":2", "\"bySuspension\":true");
    assertThat(hides.get(1).get("target_type")).isEqualTo("COMMUNITY_COMMENT");
    assertThat(audits("MEMBER_SUSPEND").get(0).get("detail_json").toString())
        .contains("\"hiddenPosts\":1", "\"hiddenComments\":1");

    mockMvc
        .perform(get("/api/v1/community/posts").cookie(first))
        .andExpect(jsonPath("$.items.length()").value(2));
  }

  @Test
  void suspendingFromMemberReportAlsoHidesReportedContent() throws Exception {
    long reported = createPost("신고된 글");
    long alreadyHidden = createPost("이미 숨긴 글");
    report(first, "POST", reported, "광고").andExpect(status().isCreated());
    report(first, "POST", alreadyHidden, "광고").andExpect(status().isCreated());
    report(second, "POST", alreadyHidden, "도배").andExpect(status().isCreated());
    report(first, "MEMBER", writerId, "사칭").andExpect(status().isCreated());
    action("POST", alreadyHidden, "hide", "광고 글").andExpect(status().isOk());
    // 숨긴 뒤 들어온 신고는 접수 상태로 남는다.
    jdbc.update(
        "UPDATE content_report SET status = 'RECEIVED', handled_by = NULL, handled_at = NULL"
            + " WHERE target_type = 'POST' AND target_id = ? AND reporter_id = ?",
        alreadyHidden,
        memberId("second@example.com"));

    action("MEMBER", writerId, "suspend-member", "사칭 계정").andExpect(status().isOk());

    assertThat(hiddenAt("community_post", reported)).isNotNull();
    assertThat(reportStatuses("POST", reported)).containsOnly("RESOLVED");
    assertThat(reportStatuses("POST", alreadyHidden)).containsOnly("RESOLVED");
    // 이미 숨긴 글은 다시 숨기지 않으므로 정지로 남긴 숨김 기록은 1건이다.
    assertThat(audits("REPORT_HIDE"))
        .filteredOn(row -> "이용 정지에 따른 숨김".equals(row.get("reason")))
        .hasSize(1);
    assertThat(audits("MEMBER_SUSPEND").get(0).get("detail_json").toString())
        .contains("\"reports\":1", "\"hiddenPosts\":1", "\"hiddenComments\":0");
  }

  @Test
  void restoringReportKeepsPostDeletedByAuthor() throws Exception {
    long post = createPost("작성자가 지울 글");
    long comment = comment(post, "그 글의 댓글");
    report(first, "POST", post, "광고").andExpect(status().isCreated());
    report(first, "COMMENT", comment, "욕설").andExpect(status().isCreated());
    action("POST", post, "hide", "광고 글").andExpect(status().isOk());

    mockMvc
        .perform(withCsrf(delete("/api/v1/community/posts/" + post), writer))
        .andExpect(status().isNoContent());
    action("POST", post, "restore", "오판")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.target.hidden").value(false))
        .andExpect(jsonPath("$.target.authorDeleted").value(true));

    // 관리자 복구는 deleted_at만 되돌리고 작성자 삭제는 그대로라 계속 보이지 않는다.
    mockMvc
        .perform(get("/api/v1/community/posts/{id}", post).cookie(first))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(get("/api/v1/admin/reports/COMMENT/" + comment).cookie(admin))
        .andExpect(jsonPath("$.target.authorDeleted").value(true));
    mockMvc
        .perform(
            get("/api/v1/admin/reports")
                .param("targetType", "POST")
                .param("status", "RESOLVED")
                .cookie(admin))
        .andExpect(jsonPath("$.items[0].target.authorDeleted").value(true));
  }

  @Test
  void usersCannotUseReportAdminApi() throws Exception {
    mockMvc.perform(get("/api/v1/admin/reports").cookie(first)).andExpect(status().isForbidden());
  }

  private ResultActions action(String type, long targetId, String action, String reason)
      throws Exception {
    return mockMvc.perform(
        withCsrf(
            post("/api/v1/admin/reports/" + type + "/" + targetId + "/" + action)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"reason\":\"%s\"}".formatted(reason)),
            admin));
  }

  private ResultActions report(Cookie reporter, String type, long targetId, String reason)
      throws Exception {
    return mockMvc.perform(
        withCsrf(
            post("/api/v1/community/reports")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"targetType\":\"%s\",\"targetId\":%d,\"reason\":\"%s\"}"
                        .formatted(type, targetId, reason)),
            reporter));
  }

  private long createPost(String title) throws Exception {
    return createPostBy(writer, title);
  }

  private long createPostBy(Cookie session, String title) throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                withCsrf(
                    post("/api/v1/community/posts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(
                            "{\"type\":\"NORMAL\",\"title\":\"%s\",\"body\":\"본문\"}"
                                .formatted(title)),
                    session))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private long comment(long postId, String body) throws Exception {
    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/community/posts/{id}/comments", postId)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"body\":\"%s\"}".formatted(body)),
                writer))
        .andExpect(status().isCreated());
    return jdbc.queryForObject(
        "SELECT MAX(id) FROM community_comment WHERE post_id = ?", Long.class, postId);
  }

  private long commentCount(long postId) {
    return jdbc.queryForObject(
        "SELECT comment_count FROM community_post WHERE id = ?", Long.class, postId);
  }

  private ResultActions login(String email) throws Exception {
    return mockMvc.perform(
        withCsrf(
            post("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, USER_PASSWORD)),
            null));
  }

  private Object hiddenAt(String table, long id) {
    return jdbc.queryForObject(
        "SELECT deleted_at FROM " + table + " WHERE id = ?", Object.class, id);
  }

  private List<String> reportStatuses(String targetType, long targetId) {
    return jdbc.queryForList(
        "SELECT status FROM content_report WHERE target_type = ? AND target_id = ?",
        String.class,
        targetType,
        targetId);
  }

  private List<Map<String, Object>> audits(String action) {
    return jdbc.queryForList(
        "SELECT target_type, target_id, reason, detail_json FROM admin_audit_log"
            + " WHERE action = ? ORDER BY id",
        action);
  }

  private long memberId(String email) {
    return jdbc.queryForObject("SELECT id FROM app_member WHERE email = ?", Long.class, email);
  }

  private MockHttpServletRequestBuilder withCsrf(
      MockHttpServletRequestBuilder request, Cookie session) throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    String token = JsonPath.read(csrf.getResponse().getContentAsString(), "$.token");
    request.cookie(csrf.getResponse().getCookie("XSRF-TOKEN")).header("X-XSRF-TOKEN", token);
    if (session != null) {
      request.cookie(session);
    }
    return request;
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
                        {"email":"%s","password":"%s","nickname":"%s",
                         "termsAgreed":true,"privacyAgreed":true}
                        """
                            .formatted(email, USER_PASSWORD, nickname)),
                null))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getCookie("JOBIS_SESSION");
  }
}
