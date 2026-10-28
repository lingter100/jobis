package com.jobis.api.inquiry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

/** 문의 접수·접수번호·재전송 방지·첨부 검증·본인 조회 (WF-SUP-02~04, WF-JOB-09). */
@SpringBootTest
@AutoConfigureMockMvc
class InquiryIntegrationTest {

  private static final byte[] PNG =
      bytes(new int[] {0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n', 0, 0, 0, 13});
  private static final byte[] JPEG = bytes(new int[] {0xFF, 0xD8, 0xFF, 0xE0, 0, 16});

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;

  private Cookie owner;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    owner = signup("owner@example.com", "문의하는사람");
  }

  @AfterEach
  void cleanDatabase() {
    for (String table :
        List.of(
            "inquiry_attachment",
            "inquiry",
            "member_session",
            "member_oauth_identity",
            "member_credential",
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
  }

  @Test
  void submitReturnsInquiryNumberAndReplayDoesNotCreateAnotherInquiry() throws Exception {
    String requestId = UUID.randomUUID().toString();
    MvcResult first =
        mockMvc
            .perform(submit(owner, inquiryJson(requestId, "SERVICE", null, null)))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.inquiryNo").value(org.hamcrest.Matchers.matchesPattern("^INQ-\\d{8}-0001$")))
            .andExpect(jsonPath("$.status").value("RECEIVED"))
            .andReturn();
    String inquiryNo = JsonPath.read(first.getResponse().getContentAsString(), "$.inquiryNo");

    mockMvc
        .perform(submit(owner, inquiryJson(requestId.toUpperCase(), "SERVICE", null, null)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inquiryNo").value(inquiryNo));
    assertThat(count("inquiry")).isEqualTo(1);

    mockMvc
        .perform(submit(owner, inquiryJson(UUID.randomUUID().toString(), "OTHER", null, null)))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.inquiryNo").value(inquiryNo.substring(0, 13) + "0002"));

    mockMvc
        .perform(get("/api/v1/inquiries").cookie(owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].type").value("OTHER"))
        .andExpect(jsonPath("$.items[1].inquiryNo").value(inquiryNo));
  }

  @Test
  void requiredFieldsAgreementAndPostingRulesAreValidated() throws Exception {
    String base = UUID.randomUUID().toString();
    mockMvc
        .perform(
            submit(
                owner,
                """
                {"clientRequestId":"%s","type":"SERVICE","content":"내용",
                 "replyEmail":"owner@example.com","privacyAgreed":false}
                """
                    .formatted(base)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.privacyAgreed").exists());
    mockMvc
        .perform(
            submit(
                owner,
                """
                {"clientRequestId":"not-a-uuid","type":"SERVICE","content":" ",
                 "replyEmail":"wrong","privacyAgreed":true}
                """))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.clientRequestId").exists())
        .andExpect(jsonPath("$.details.content").exists())
        .andExpect(jsonPath("$.details.replyEmail").exists());
    mockMvc
        .perform(submit(owner, inquiryJson(base, "UNKNOWN", null, null)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(submit(owner, inquiryJson(base, "SERVICE", "posting-1", null)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.postingId").exists());
    mockMvc
        .perform(submit(owner, inquiryJson(base, "JOB_POSTING", "posting-1", "javascript:alert(1)")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.postingUrl").exists());
    assertThat(count("inquiry")).isZero();

    MvcResult created =
        mockMvc
            .perform(
                submit(
                    owner,
                    inquiryJson(
                        base,
                        "JOB_POSTING",
                        "Saramin-ABC",
                        "https://jobis.example/jobs/view/?id=Saramin-ABC")))
            .andExpect(status().isCreated())
            .andReturn();
    long id = id(created);
    mockMvc
        .perform(get("/api/v1/inquiries/" + id).cookie(owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.postingId").value("Saramin-ABC"))
        .andExpect(jsonPath("$.postingUrl").value("https://jobis.example/jobs/view/?id=Saramin-ABC"))
        .andExpect(jsonPath("$.content").value("문의 내용"))
        .andExpect(jsonPath("$.answer").doesNotExist());
  }

  @Test
  void attachmentsMustBeRealImagesWithinCountAndSize() throws Exception {
    String json = inquiryJson(UUID.randomUUID().toString(), "BUG_REPORT", null, null);
    mockMvc
        .perform(
            submit(owner, json, image("fake.png", "image/png", "<svg>".getBytes(StandardCharsets.UTF_8))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("UNSUPPORTED_ATTACHMENT_TYPE"));
    mockMvc
        .perform(
            submit(
                owner,
                json,
                image("1.png", "image/png", PNG),
                image("2.png", "image/png", PNG),
                image("3.png", "image/png", PNG),
                image("4.png", "image/png", PNG)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.attachments").exists());
    byte[] tooLarge = Arrays.copyOf(PNG, 5 * 1024 * 1024 + 1);
    mockMvc
        .perform(submit(owner, json, image("big.png", "image/png", tooLarge)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("ATTACHMENT_TOO_LARGE"));
    assertThat(count("inquiry")).isZero();

    MvcResult created =
        mockMvc
            .perform(
                submit(
                    owner,
                    json,
                    image("C:\\Users\\me\\화면.gif", "image/gif", PNG),
                    image("photo.jpg", "image/jpeg", JPEG)))
            .andExpect(status().isCreated())
            .andReturn();
    long id = id(created);
    MvcResult detail =
        mockMvc
            .perform(get("/api/v1/inquiries/" + id).cookie(owner))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.attachments.length()").value(2))
            .andExpect(jsonPath("$.attachments[0].originalName").value("화면.gif"))
            .andExpect(jsonPath("$.attachments[0].contentType").value("image/png"))
            .andExpect(jsonPath("$.attachments[1].contentType").value("image/jpeg"))
            .andExpect(jsonPath("$.attachments[0].content").doesNotExist())
            .andReturn();
    long attachmentId =
        ((Number) JsonPath.read(detail.getResponse().getContentAsString(), "$.attachments[0].id"))
            .longValue();
    mockMvc
        .perform(get("/api/v1/inquiries/" + id + "/attachments/" + attachmentId).cookie(owner))
        .andExpect(status().isOk())
        .andExpect(content().contentType(MediaType.IMAGE_PNG))
        .andExpect(content().bytes(PNG))
        .andExpect(header().string("X-Content-Type-Options", "nosniff"))
        .andExpect(header().string("Cache-Control", "private, no-store"));
  }

  @Test
  void membersCanOnlySeeTheirOwnInquiries() throws Exception {
    long id =
        id(
            mockMvc
                .perform(
                    submit(
                        owner,
                        inquiryJson(UUID.randomUUID().toString(), "ACCOUNT", null, null),
                        image("a.png", "image/png", PNG)))
                .andExpect(status().isCreated())
                .andReturn());
    long attachmentId =
        jdbc.queryForObject("SELECT id FROM inquiry_attachment WHERE inquiry_id = ?", Long.class, id);

    Cookie other = signup("other@example.com", "다른사람");
    mockMvc
        .perform(get("/api/v1/inquiries").cookie(other))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(0));
    mockMvc
        .perform(get("/api/v1/inquiries/" + id).cookie(other))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("INQUIRY_NOT_FOUND"));
    mockMvc
        .perform(get("/api/v1/inquiries/" + id + "/attachments/" + attachmentId).cookie(other))
        .andExpect(status().isNotFound());
    mockMvc.perform(get("/api/v1/inquiries")).andExpect(status().isUnauthorized());
  }

  private MockMultipartHttpServletRequestBuilder submit(
      Cookie session, String json, MockMultipartFile... files) throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    MockMultipartHttpServletRequestBuilder request =
        multipart("/api/v1/inquiries")
            .file(
                new MockMultipartFile(
                    "inquiry", "", MediaType.APPLICATION_JSON_VALUE, json.getBytes(StandardCharsets.UTF_8)));
    for (MockMultipartFile file : files) {
      request.file(file);
    }
    request
        .cookie(session, csrf.getResponse().getCookie("XSRF-TOKEN"))
        .header("X-XSRF-TOKEN", JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"));
    return request;
  }

  private static MockMultipartFile image(String name, String type, byte[] content) {
    return new MockMultipartFile("attachments", name, type, content);
  }

  private static String inquiryJson(String requestId, String type, String postingId, String postingUrl) {
    return """
        {"clientRequestId":"%s","type":"%s","content":"  문의 내용  ","replyEmail":"owner@example.com",
         "privacyAgreed":true,"postingId":%s,"postingUrl":%s}
        """
        .formatted(requestId, type, quote(postingId), quote(postingUrl));
  }

  private static String quote(String value) {
    return value == null ? "null" : "\"" + value + "\"";
  }

  private long id(MvcResult result) throws Exception {
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private long count(String table) {
    return jdbc.queryForObject("SELECT COUNT(*) FROM " + table, Long.class);
  }

  private Cookie signup(String email, String nickname) throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    return mockMvc
        .perform(
            post("/api/v1/auth/signup")
                .cookie(csrf.getResponse().getCookie("XSRF-TOKEN"))
                .header("X-XSRF-TOKEN", JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email":"%s","password":"safe-password1!","nickname":"%s",
                     "termsAgreed":true,"privacyAgreed":true}
                    """
                        .formatted(email, nickname)))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getCookie("JOBIS_SESSION");
  }

  private static byte[] bytes(int[] values) {
    byte[] result = new byte[values.length];
    for (int index = 0; index < values.length; index++) {
      result[index] = (byte) values[index];
    }
    return result;
  }
}
