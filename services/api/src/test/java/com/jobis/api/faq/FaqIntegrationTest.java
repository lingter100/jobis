package com.jobis.api.faq;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** FAQ 노출·정렬과 관리자 작성·수정·게시 전환·순서 변경·감사 로그 (WF-ADM-10, WF-SUP-01). */
@SpringBootTest
@AutoConfigureMockMvc
class FaqIntegrationTest {

  private static final String ADMIN_EMAIL = "admin@jobis.test";
  private static final String ADMIN_INITIAL = "initial-admin1!";
  private static final String ADMIN_PASSWORD = "changed-admin2@";

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired DataSource dataSource;
  @Autowired AdminAccountService accountService;

  private Cookie admin;

  @BeforeEach
  void setUp() throws Exception {
    new ResourceDatabasePopulator(new ClassPathResource("admin-test-schema.sql"))
        .execute(dataSource);
    cleanDatabase();
    admin = readyAdmin();
  }

  /** 다른 테스트가 회원을 지울 수 있도록 FAQ·감사 로그를 남기지 않는다. */
  @AfterEach
  void cleanDatabase() {
    for (String table :
        List.of(
            "faq",
            "admin_audit_log",
            "member_session",
            "member_oauth_identity",
            "member_credential",
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
  }

  @Test
  void usersSeeOnlyPublishedFaqsInCategoryAndDisplayOrder() throws Exception {
    long selfService = create("SELF_SERVICE", "셀프 질문", true);
    long troubleFirst = create("TROUBLESHOOTING", "문제 해결 첫 질문", true);
    long hidden = create("TROUBLESHOOTING", "숨긴 질문", false);
    long troubleSecond = create("TROUBLESHOOTING", "문제 해결 둘째 질문", true);
    long newFeature = create("NEW_FEATURE", "신규 기능 질문", true);

    mockMvc
        .perform(get("/api/v1/faqs"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(4))
        .andExpect(jsonPath("$[0].id").value(newFeature))
        .andExpect(jsonPath("$[1].id").value(troubleFirst))
        .andExpect(jsonPath("$[2].id").value(troubleSecond))
        .andExpect(jsonPath("$[3].id").value(selfService))
        .andExpect(jsonPath("$[0].answer").value("답변입니다."))
        .andExpect(jsonPath("$[0].published").doesNotExist());

    mockMvc
        .perform(get("/api/v1/admin/faqs").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(5))
        .andExpect(jsonPath("$[2].id").value(hidden))
        .andExpect(jsonPath("$[2].published").value(false))
        .andExpect(jsonPath("$[2].sortOrder").value(2));
  }

  @Test
  void editsAreAuditedAndCategoryChangeMovesToEnd() throws Exception {
    long first = create("TROUBLESHOOTING", "비밀번호를 잊었어요", true);
    long moving = create("NEW_FEATURE", "옮길 질문", true);
    create("TROUBLESHOOTING", "둘째 질문", true);

    mockMvc
        .perform(
            withJson(
                put("/api/v1/admin/faqs/" + moving),
                faqJson("TROUBLESHOOTING", "옮긴 질문", "새 답변", false)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.category").value("TROUBLESHOOTING"))
        .andExpect(jsonPath("$.sortOrder").value(3))
        .andExpect(jsonPath("$.published").value(false));
    mockMvc
        .perform(
            withJson(
                put("/api/v1/admin/faqs/" + first),
                faqJson("TROUBLESHOOTING", "비밀번호를 잊었어요", "답변입니다.", true)))
        .andExpect(status().isOk());

    List<Map<String, Object>> rows =
        jdbc.queryForList(
            "SELECT action, target_type, target_id, detail_json FROM admin_audit_log "
                + "WHERE target_type = 'FAQ' ORDER BY id");
    assertThat(rows).hasSize(4);
    assertThat(rows).allSatisfy(row -> assertThat(row.get("action")).isEqualTo("FAQ_EDIT"));
    Map<String, Object> update = rows.get(3);
    assertThat(update.get("target_id")).isEqualTo(Long.toString(moving));
    assertThat(update.get("detail_json").toString())
        .contains("NEW_FEATURE", "TROUBLESHOOTING", "옮긴 질문", "changed")
        .doesNotContain("새 답변");

    mockMvc
        .perform(
            withJson(put("/api/v1/admin/faqs/999999"), faqJson("NEW_FEATURE", "질문", "답변", true)))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("FAQ_NOT_FOUND"));
  }

  @Test
  void reorderRequiresEveryFaqInCategoryExactlyOnce() throws Exception {
    long a = create("CUSTOM_USE", "가", true);
    long b = create("CUSTOM_USE", "나", true);
    long c = create("CUSTOM_USE", "다", true);
    long other = create("SELF_SERVICE", "다른 분류", true);

    for (String ids : List.of("[%d,%d]".formatted(a, b), "[%d,%d,%d]".formatted(a, b, other),
        "[%d,%d,%d,%d]".formatted(a, b, c, c))) {
      mockMvc
          .perform(withJson(put("/api/v1/admin/faqs/order"), orderJson("CUSTOM_USE", ids)))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.code").value("FAQ_ORDER_MISMATCH"));
    }

    mockMvc
        .perform(
            withJson(
                put("/api/v1/admin/faqs/order"),
                orderJson("CUSTOM_USE", "[%d,%d,%d]".formatted(c, a, b))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].id").value(c))
        .andExpect(jsonPath("$[0].sortOrder").value(1))
        .andExpect(jsonPath("$[2].id").value(b));
    mockMvc
        .perform(get("/api/v1/faqs"))
        .andExpect(jsonPath("$[0].id").value(c))
        .andExpect(jsonPath("$[1].id").value(a));

    Map<String, Object> audit =
        jdbc.queryForMap(
            "SELECT target_id, detail_json FROM admin_audit_log ORDER BY id DESC LIMIT 1");
    assertThat(audit.get("target_id")).isEqualTo("CUSTOM_USE");
    assertThat(audit.get("detail_json").toString()).contains("order");
  }

  @Test
  void faqInputIsValidatedAndAdminApiIsProtected() throws Exception {
    mockMvc
        .perform(withJson(post("/api/v1/admin/faqs"), faqJson("NEW_FEATURE", " ", "답변", true)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.question").exists());
    mockMvc
        .perform(withJson(post("/api/v1/admin/faqs"), faqJson("UNKNOWN", "질문", "답변", true)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            withJson(
                post("/api/v1/admin/faqs"),
                faqJson("NEW_FEATURE", "질문", "가".repeat(5_001), true)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.answer").exists());

    mockMvc.perform(get("/api/v1/admin/faqs")).andExpect(status().isUnauthorized());
    Cookie user = signupUser();
    mockMvc.perform(get("/api/v1/admin/faqs").cookie(user)).andExpect(status().isForbidden());
  }

  private long create(String category, String question, boolean published) throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                withJson(
                    post("/api/v1/admin/faqs"), faqJson(category, question, "답변입니다.", published)))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private String faqJson(String category, String question, String answer, boolean published) {
    return "{\"category\":\"%s\",\"question\":\"%s\",\"answer\":\"%s\",\"published\":%s}"
        .formatted(category, question, answer, published);
  }

  private String orderJson(String category, String ids) {
    return "{\"category\":\"%s\",\"ids\":%s}".formatted(category, ids);
  }

  private MockHttpServletRequestBuilder withJson(MockHttpServletRequestBuilder request, String json)
      throws Exception {
    return withCsrf(request).contentType(MediaType.APPLICATION_JSON).content(json);
  }

  private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request)
      throws Exception {
    MvcResult csrf =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token");
    return request
        .cookie(admin, csrf.getResponse().getCookie("XSRF-TOKEN"))
        .header("X-XSRF-TOKEN", token);
  }

  private Cookie readyAdmin() throws Exception {
    assertThat(accountService.bootstrap(ADMIN_EMAIL, ADMIN_INITIAL)).isTrue();
    Cookie session = login(ADMIN_EMAIL, ADMIN_INITIAL);
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    mockMvc
        .perform(
            post("/api/v1/admin/auth/password")
                .cookie(session, csrf.getResponse().getCookie("XSRF-TOKEN"))
                .header(
                    "X-XSRF-TOKEN",
                    JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"currentPassword\":\"%s\",\"newPassword\":\"%s\"}"
                        .formatted(ADMIN_INITIAL, ADMIN_PASSWORD)))
        .andExpect(status().isNoContent());
    return session;
  }

  private Cookie login(String email, String password) throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    return mockMvc
        .perform(
            post("/api/v1/admin/auth/login")
                .cookie(csrf.getResponse().getCookie("XSRF-TOKEN"))
                .header(
                    "X-XSRF-TOKEN",
                    JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password)))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getCookie("JOBIS_SESSION");
  }

  private Cookie signupUser() throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    return mockMvc
        .perform(
            post("/api/v1/auth/signup")
                .cookie(csrf.getResponse().getCookie("XSRF-TOKEN"))
                .header(
                    "X-XSRF-TOKEN",
                    JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email":"user@example.com","password":"safe-password1!","nickname":"일반회원",
                     "termsAgreed":true,"privacyAgreed":true}
                    """))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getCookie("JOBIS_SESSION");
  }
}
