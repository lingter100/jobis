package com.jobis.api.coverletterai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.privacy.PersonalDataCipher;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:coverletterai;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=0",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql"
    })
@AutoConfigureMockMvc
// DB 초기화만으로는 회원별 사용 횟수 메모리가 초기화되지 않는다. 시험마다 실제 제한기를 새로 만든다.
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class CoverLetterAiIntegrationTest {
  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired PersonalDataCipher cipher;
  @MockitoBean CoverLetterAiGateway gateway;
  @MockitoBean CoverLetterPostingGateway postingGateway;

  @BeforeEach
  void setup() {
    jdbc.update("DELETE FROM experience_skill");
    jdbc.update("DELETE FROM experience");
    jdbc.update("DELETE FROM app_member");
    for (long id : new long[] {1, 2}) {
      jdbc.update(
          """
          INSERT INTO app_member
          (id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
          VALUES (?, ?, ?, 'USER', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
                  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          """,
          id,
          id + "@example.test",
          "합성회원" + id);
    }
    insertExperience("00000000-0000-4000-8000-000000000001", 1, "내 경험", "가".repeat(5000));
    insertExperience("00000000-0000-4000-8000-000000000002", 2, "다른 회원 경험", "전송 금지");
    when(gateway.generate(any(), anyString()))
        .thenReturn(
            new CoverLetterAiResult(
                "gpt-5.4-nano",
                "가".repeat(679),
                679,
                630,
                679,
                700,
                List.of("경험과 질문을 연결했습니다."),
                List.of(
                    new CoverLetterAiResult.Evidence(
                        "00000000-0000-4000-8000-000000000001", "모델 제목", List.of("개선")),
                    new CoverLetterAiResult.Evidence("unknown", "알 수 없음", List.of("허위"))),
                List.of("00000000-0000-4000-8000-000000000001", "unknown"),
                List.of(),
                List.of(),
                false,
                false));
  }

  @Test
  void usesOnlyAuthenticatedOwnersExperiencesAndFiltersUnknownEvidence() throws Exception {
    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body("draft", "", true)))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(header().exists("X-Request-ID"))
        .andExpect(jsonPath("$.model").value("gpt-5.4-nano"))
        .andExpect(jsonPath("$.minimumLength").value(630))
        .andExpect(jsonPath("$.targetLength").value(679))
        .andExpect(jsonPath("$.evidence.length()").value(1))
        .andExpect(jsonPath("$.evidence[0].title").value("내 경험"));

    var captor = ArgumentCaptor.forClass(CoverLetterAiGateway.Request.class);
    var requestId = ArgumentCaptor.forClass(String.class);
    org.mockito.Mockito.verify(gateway).generate(captor.capture(), requestId.capture());
    var request = captor.getValue();
    assertThat(request.experiences()).hasSize(1);
    assertThat(request.experiences().getFirst().content()).hasSize(4000);
    assertThat(request.experiences().getFirst().title()).isEqualTo("내 경험");
    assertThat(java.util.UUID.fromString(requestId.getValue())).isNotNull();
  }

  @Test
  void resolvesPostingOnServerAndIgnoresBrowserJobContext() throws Exception {
    when(postingGateway.load("posting-1", "posting-1-1"))
        .thenReturn(
            new CoverLetterAiGateway.JobPosting(
                "posting-1",
                "posting-1-1",
                "검증기업",
                "백엔드 채용",
                "백엔드 개발",
                "API를 안정적으로 개발하고 운영합니다.",
                List.of(),
                List.of(),
                List.of(),
                List.of("백엔드")));
    when(gateway.generate(any(), anyString()))
        .thenReturn(
            new CoverLetterAiResult(
                "gpt-5.4-nano",
                "가".repeat(679),
                679,
                630,
                679,
                700,
                List.of("공고와 경험 연결"),
                List.of(
                    new CoverLetterAiResult.Evidence(
                        "00000000-0000-4000-8000-000000000001", "모델 제목", List.of("개선"))),
                List.of("00000000-0000-4000-8000-000000000001"),
                List.of("posting-description", "unknown"),
                List.of(),
                false,
                true));

    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"question":"지원 동기와 입사 후 목표를 작성해 주세요.",
                     "jobContext":"브라우저가 주입한 내용","postingId":"posting-1",
                     "positionId":"posting-1-1","maxLength":700,"mode":"draft",
                     "currentAnswer":"","questionConfirmed":true}
                    """))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.matchedJobRequirementIds[0]").value("posting-description"))
        .andExpect(jsonPath("$.matchedJobRequirementIds.length()").value(1))
        .andExpect(jsonPath("$.usedExperienceIds[0]")
            .value("00000000-0000-4000-8000-000000000001"))
        .andExpect(jsonPath("$.corrected").value(true));

    var captor = ArgumentCaptor.forClass(CoverLetterAiGateway.Request.class);
    org.mockito.Mockito.verify(gateway).generate(captor.capture(), anyString());
    assertThat(captor.getValue().jobContext()).isEmpty();
    assertThat(captor.getValue().jobPosting().companyName()).isEqualTo("검증기업");
    assertThat(captor.getValue().jobPosting().description()).contains("API를 안정적으로");
  }

  @Test
  void requiresPostingAndPositionIdentifiersTogether() throws Exception {
    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"question":"지원 동기","postingId":"posting-1","maxLength":700,
                     "mode":"draft","currentAnswer":"","questionConfirmed":true}
                    """))
        .andExpect(status().isBadRequest());
  }

  @Test
  void requiresAuthenticationCsrfAndExplicitQuestionConfirmation() throws Exception {
    var endpoint = "/api/v1/cover-letter-ai/suggestions";
    mvc.perform(post(endpoint).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(body("draft", "", true)))
        .andExpect(status().isUnauthorized());
    mvc.perform(post(endpoint).with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(body("draft", "", true)))
        .andExpect(status().isForbidden());
    mvc.perform(
            post(endpoint)
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body("draft", "", false)))
        .andExpect(status().isBadRequest());
  }

  @Test
  void revisionRequiresCurrentAnswer() throws Exception {
    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body("revise", "   ", true)))
        .andExpect(status().isBadRequest());
  }

  @Test
  void invalidProviderLengthCannotReachBrowser() throws Exception {
    when(gateway.generate(any(), anyString()))
        .thenReturn(
            new CoverLetterAiResult(
                "gpt-5.4-nano",
                "짧은 답변",
                99,
                630,
                679,
                700,
                List.of("이유"),
                List.of(),
                List.of(),
                List.of(),
                List.of(),
                false,
                false));
    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body("draft", "", true)))
        .andExpect(status().isBadGateway())
        .andExpect(header().exists("X-Request-ID"))
        .andExpect(jsonPath("$.code").value("COVER_LETTER_AI_INVALID_OUTPUT"))
        .andExpect(jsonPath("$.details.requestId").isString());
  }

  @Test
  void returnsAnswerBelowNinetyPercentWithUnmetLengthStatus() throws Exception {
    when(gateway.generate(any(), anyString()))
        .thenReturn(
            new CoverLetterAiResult(
                "gpt-5.4-nano",
                "가".repeat(629),
                629,
                630,
                679,
                700,
                List.of("이유"),
                List.of(),
                List.of(),
                List.of(),
                List.of(),
                false,
                false));
    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body("draft", "", true)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.answer").value("가".repeat(629)))
        .andExpect(jsonPath("$.characterCount").value(629))
        .andExpect(jsonPath("$.minimumLength").value(630))
        .andExpect(jsonPath("$.lengthRequirementMet").value(false));
  }

  @Test
  void returnsDistinctAiFailureCodeWithTraceableRequestId() throws Exception {
    when(gateway.generate(any(), anyString()))
        .thenThrow(CoverLetterAiException.outputTruncated());
    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body("draft", "", true)))
        .andExpect(status().isBadGateway())
        .andExpect(header().exists("X-Request-ID"))
        .andExpect(jsonPath("$.code").value("COVER_LETTER_AI_OUTPUT_TRUNCATED"))
        .andExpect(jsonPath("$.details.requestId").isString());
  }

  @Test
  void validatesCharacterCountInBrowserUtf16Units() throws Exception {
    when(gateway.generate(any(), anyString()))
        .thenReturn(
            new CoverLetterAiResult(
                "gpt-5.4-nano",
                "가".repeat(628) + "😀",
                630,
                630,
                679,
                700,
                List.of("이유"),
                List.of(),
                List.of(),
                List.of(),
                List.of(),
                false,
                false));
    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body("draft", "", true)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.characterCount").value(630));
  }

  @Test
  void invalidProviderTextListCannotReachBrowser() throws Exception {
    when(gateway.generate(any(), anyString()))
        .thenReturn(
            new CoverLetterAiResult(
                "gpt-5.4-nano",
                "가".repeat(630),
                630,
                630,
                679,
                700,
                java.util.Collections.singletonList(null),
                List.of(),
                List.of(),
                List.of(),
                List.of(),
                false,
                false));
    mvc.perform(
            post("/api/v1/cover-letter-ai/suggestions")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body("draft", "", true)))
        .andExpect(status().isBadGateway())
        .andExpect(header().exists("X-Request-ID"))
        .andExpect(jsonPath("$.code").value("COVER_LETTER_AI_INVALID_OUTPUT"))
        .andExpect(jsonPath("$.details.requestId").isString());
  }

  private void insertExperience(String id, long memberId, String title, String content) {
    jdbc.update(
        """
        INSERT INTO experience
        (id,member_id,title,content_enc,source,created_at,updated_at,revision)
        VALUES (?, ?, ?, ?, 'MANUAL', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)
        """,
        id,
        memberId,
        title,
        cipher.encrypt(content));
  }

  private RequestPostProcessor owner(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.test", "합성회원", "USER"),
            null,
            List.of()));
  }

  private String body(String mode, String answer, boolean confirmed) {
    return """
        {"question":"지원 동기와 입사 후 목표를 작성해 주세요.",
         "jobContext":"합성기업 백엔드 개발","maxLength":700,
         "mode":"%s","currentAnswer":"%s","questionConfirmed":%s}
        """
        .formatted(mode, answer, confirmed);
  }
}
