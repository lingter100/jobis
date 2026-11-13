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
import com.jobis.api.common.privacy.PersonalDataCipher;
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

/** 문의 접수·접수번호·재전송 방지·첨부 검증·추가 질문 대화·본인 조회 (WF-SUP-02~04, WF-JOB-09, ADR-0073). */
@SpringBootTest
@AutoConfigureMockMvc
class InquiryIntegrationTest {

  private static final byte[] PNG =
      bytes(new int[] {0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n', 0, 0, 0, 13});
  private static final byte[] JPEG = bytes(new int[] {0xFF, 0xD8, 0xFF, 0xE0, 0, 16});

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired PersonalDataCipher cipher;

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
            "inquiry_message",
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
    // 답변 이메일은 DB에 암호문으로 저장한다 (ADR-0163). 관리자 화면 조회는 AdminInquiryIntegrationTest가 확인한다.
    assertThat(jdbc.queryForObject("SELECT reply_email_enc FROM inquiry", String.class))
        .startsWith("v1:")
        .doesNotContain("owner@example.com");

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
        .andExpect(jsonPath("$.messages.length()").value(0))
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
    byte[] tooLarge = Arrays.copyOf(PNG, 2 * 1024 * 1024 + 1);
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

    // 문의 내용과 첨부 이미지는 DB에 암호문으로만 남는다 (ADR-0165).
    String storedContent =
        jdbc.queryForObject("SELECT content_enc FROM inquiry WHERE id = ?", String.class, id);
    assertThat(storedContent).startsWith(cipher.currentCipherPrefix()).doesNotContain("문의 내용");
    assertThat(cipher.decrypt(storedContent)).isEqualTo("문의 내용");
    String storedImage =
        jdbc.queryForObject(
            "SELECT content_enc FROM inquiry_attachment WHERE id = ?", String.class, attachmentId);
    assertThat(storedImage).startsWith(cipher.currentCipherPrefix());
    assertThat(cipher.decryptBytes(storedImage)).isEqualTo(PNG);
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

  @Test
  void followUpJoinsConversationAndReturnsInquiryToReceived() throws Exception {
    long id = createInquiry(image("first.png", "image/png", PNG));
    Long ownerId = jdbc.queryForObject("SELECT member_id FROM inquiry WHERE id = ?", Long.class, id);
    // 관리자 답변 API는 스토리 5에서 만든다. 여기서는 답변이 달린 상태를 DB에 직접 만든다.
    jdbc.update(
        "UPDATE inquiry SET status = 'ANSWERED', answered_at = CURRENT_TIMESTAMP, "
            + "last_answered_at = CURRENT_TIMESTAMP WHERE id = ?",
        id);
    jdbc.update(
        "INSERT INTO inquiry_message (inquiry_id, author_type, author_member_id, body_enc, "
            + "client_request_id, created_at) VALUES (?, 'ADMIN', ?, ?, ?, CURRENT_TIMESTAMP)",
        id,
        ownerId,
        cipher.encrypt("확인해 볼게요."),
        UUID.randomUUID().toString());

    String requestId = UUID.randomUUID().toString();
    MvcResult followUp =
        mockMvc
            .perform(
                message(owner, id, messageJson(requestId, "  추가로 궁금해요.  "), image("more.jpg", "image/jpeg", JPEG)))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.authorType").value("USER"))
            .andExpect(jsonPath("$.body").value("추가로 궁금해요."))
            .andExpect(jsonPath("$.attachments.length()").value(1))
            .andExpect(jsonPath("$.attachments[0].contentType").value("image/jpeg"))
            .andReturn();
    long messageId = id(followUp);

    mockMvc
        .perform(message(owner, id, messageJson(requestId.toUpperCase(), "다시 보낸 글")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(messageId))
        .andExpect(jsonPath("$.body").value("추가로 궁금해요."));
    assertThat(count("inquiry_message")).isEqualTo(2);

    mockMvc
        .perform(get("/api/v1/inquiries/" + id).cookie(owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("RECEIVED"))
        .andExpect(jsonPath("$.attachments.length()").value(1))
        .andExpect(jsonPath("$.attachments[0].originalName").value("first.png"))
        .andExpect(jsonPath("$.messages.length()").value(2))
        .andExpect(jsonPath("$.messages[0].authorType").value("ADMIN"))
        .andExpect(jsonPath("$.messages[0].attachments.length()").value(0))
        .andExpect(jsonPath("$.messages[1].id").value(messageId))
        .andExpect(jsonPath("$.messages[1].attachments[0].originalName").value("more.jpg"))
        .andExpect(jsonPath("$.messages[1].authorMemberId").doesNotExist());

    // 대화 글도 DB에 암호문으로만 남는다 (ADR-0165).
    String storedBody =
        jdbc.queryForObject(
            "SELECT body_enc FROM inquiry_message WHERE id = ?", String.class, messageId);
    assertThat(storedBody).startsWith(cipher.currentCipherPrefix()).doesNotContain("궁금해요");
    assertThat(cipher.decrypt(storedBody)).isEqualTo("추가로 궁금해요.");
  }

  @Test
  void closedInquiryRejectsFollowUpAndOthersCannotWrite() throws Exception {
    long id = createInquiry();
    Cookie other = signup("other@example.com", "다른사람");
    mockMvc
        .perform(message(other, id, messageJson(UUID.randomUUID().toString(), "남의 문의")))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("INQUIRY_NOT_FOUND"));
    mockMvc
        .perform(message(owner, id, messageJson(UUID.randomUUID().toString(), " ")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.body").exists());

    jdbc.update(
        "UPDATE inquiry SET status = 'CLOSED', closed_at = CURRENT_TIMESTAMP, "
            + "closed_reason = '자동 종료' WHERE id = ?",
        id);
    mockMvc
        .perform(message(owner, id, messageJson(UUID.randomUUID().toString(), "더 묻고 싶어요")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("INQUIRY_CLOSED"));
    assertThat(count("inquiry_message")).isZero();
  }

  @Test
  void inquiryKeepsAtMostTenAttachmentsAcrossConversation() throws Exception {
    long id =
        createInquiry(
            image("1.png", "image/png", PNG), image("2.png", "image/png", PNG), image("3.png", "image/png", PNG));
    for (int round = 0; round < 2; round++) {
      mockMvc
          .perform(
              message(
                  owner,
                  id,
                  messageJson(UUID.randomUUID().toString(), "첨부 " + round),
                  image("a.png", "image/png", PNG),
                  image("b.png", "image/png", PNG),
                  image("c.png", "image/png", PNG)))
          .andExpect(status().isCreated());
    }
    assertThat(count("inquiry_attachment")).isEqualTo(9);

    mockMvc
        .perform(
            message(
                owner,
                id,
                messageJson(UUID.randomUUID().toString(), "두 개 더"),
                image("d.png", "image/png", PNG),
                image("e.png", "image/png", PNG)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.attachments").exists());
    assertThat(count("inquiry_message")).isEqualTo(2);

    mockMvc
        .perform(
            message(
                owner,
                id,
                messageJson(UUID.randomUUID().toString(), "하나 더"),
                image("f.png", "image/png", PNG)))
        .andExpect(status().isCreated());
    assertThat(count("inquiry_attachment")).isEqualTo(10);
  }

  private long createInquiry(MockMultipartFile... files) throws Exception {
    return id(
        mockMvc
            .perform(submit(owner, inquiryJson(UUID.randomUUID().toString(), "SERVICE", null, null), files))
            .andExpect(status().isCreated())
            .andReturn());
  }

  private MockMultipartHttpServletRequestBuilder message(
      Cookie session, long inquiryId, String json, MockMultipartFile... files) throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    MockMultipartHttpServletRequestBuilder request =
        multipart("/api/v1/inquiries/" + inquiryId + "/messages")
            .file(
                new MockMultipartFile(
                    "message", "", MediaType.APPLICATION_JSON_VALUE, json.getBytes(StandardCharsets.UTF_8)));
    for (MockMultipartFile file : files) {
      request.file(file);
    }
    request
        .cookie(session, csrf.getResponse().getCookie("XSRF-TOKEN"))
        .header("X-XSRF-TOKEN", JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"));
    return request;
  }

  private static String messageJson(String requestId, String body) {
    return "{\"clientRequestId\":\"%s\",\"body\":\"%s\"}".formatted(requestId, body);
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
