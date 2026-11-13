package com.jobis.api.coverletterai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class CoverLetterAiGatewayTest {
  private static final String REQUEST_ID = "00000000-0000-4000-8000-000000000001";
  private HttpServer server;
  private String response;
  private int status;
  private String authorization;
  private String requestId;
  private String requestBody;
  private String upgrade;

  @BeforeEach
  void setup() throws Exception {
    status = 200;
    response =
        """
        {"model":"gpt-5.4-nano","answer":"합성 답변","characterCount":5,
         "minimumLength":630,"targetLength":679,"maxLength":700,
         "reasons":["경험 연결"],"evidence":[],"usedExperienceIds":[],
         "matchedJobRequirementIds":[],"missingInformation":[],"safetyTrimmed":false,
         "corrected":false}
        """;
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/internal/cover-letter/generate",
        exchange -> {
          authorization = exchange.getRequestHeaders().getFirst("Authorization");
          requestId = exchange.getRequestHeaders().getFirst("X-Request-ID");
          upgrade = exchange.getRequestHeaders().getFirst("Upgrade");
          requestBody =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(status, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
  }

  @AfterEach
  void stop() {
    server.stop(0);
  }

  @Test
  void sendsOnlyInternalAuthenticatedJsonAndReadsValidatedShape() {
    String token = "synthetic-cover-letter-token-123456789";
    var gateway =
        new CoverLetterAiGateway(
            "http://127.0.0.1:" + server.getAddress().getPort(), token, new ObjectMapper());
    var result =
        gateway.generate(
            new CoverLetterAiGateway.Request(
                "지원 동기",
                "합성기업 백엔드 개발",
                null,
                700,
                "draft",
                "",
                List.of(
                    new CoverLetterAiGateway.Experience(
                        "experience-1", "경험", "내용", "역할", "행동", "결과", List.of("Java")))),
            REQUEST_ID);

    assertThat(authorization).isEqualTo("Bearer " + token);
    assertThat(requestId).isEqualTo(REQUEST_ID);
    assertThat(upgrade).isNull();
    assertThat(requestBody).contains("\"question\":\"지원 동기\"");
    assertThat(requestBody).doesNotContain("memberId", "email");
    assertThat(result.model()).isEqualTo("gpt-5.4-nano");
    assertThat(result.answer()).isEqualTo("합성 답변");
  }

  @Test
  void mapsProviderConfigurationErrorWithoutExposingBody() {
    status = 503;
    response = "{\"detail\":\"COVER_LETTER_AI_NOT_CONFIGURED\"}";
    var gateway =
        new CoverLetterAiGateway(
            "http://127.0.0.1:" + server.getAddress().getPort(),
            "synthetic-cover-letter-token-123456789",
            new ObjectMapper());

    assertThatThrownBy(
            () ->
                gateway.generate(
                    new CoverLetterAiGateway.Request(
                        "문항", "합성기업", null, 0, "draft", "", List.of()),
                    REQUEST_ID))
        .isInstanceOf(CoverLetterAiException.class)
        .hasMessageContaining("서버 키");
  }

  @Test
  void rejectsShortInternalTokenBeforeNetworkCall() {
    var gateway =
        new CoverLetterAiGateway(
            "http://127.0.0.1:" + server.getAddress().getPort(), "short", new ObjectMapper());
    assertThatThrownBy(
            () ->
                gateway.generate(
                    new CoverLetterAiGateway.Request(
                        "문항", "합성기업", null, 0, "draft", "", List.of()),
                    REQUEST_ID))
        .isInstanceOf(CoverLetterAiException.class)
        .hasMessageContaining("서버 키");
    assertThat(requestBody).isNull();
  }

  @Test
  void preservesKnownFailureCodesFromAiService() {
    var gateway =
        new CoverLetterAiGateway(
            "http://127.0.0.1:" + server.getAddress().getPort(),
            "synthetic-cover-letter-token-123456789",
            new ObjectMapper());
    status = 502;
    for (String code :
        List.of(
            "COVER_LETTER_AI_LENGTH_TARGET_NOT_MET",
            "COVER_LETTER_AI_JOB_CONTEXT_NOT_MET",
            "COVER_LETTER_AI_OUTPUT_TRUNCATED",
            "COVER_LETTER_AI_SCHEMA_MISMATCH",
            "COVER_LETTER_AI_CONTENT_FILTERED",
            "COVER_LETTER_AI_PROVIDER_REJECTED",
            "COVER_LETTER_AI_INVALID_REQUEST",
            "COVER_LETTER_AI_INTERNAL_ERROR")) {
      response = "{\"detail\":\"" + code + "\"}";
      assertThatThrownBy(
              () ->
                  gateway.generate(
                      new CoverLetterAiGateway.Request(
                          "문항", "합성기업", null, 0, "draft", "", List.of()),
                      REQUEST_ID))
          .isInstanceOf(CoverLetterAiException.class)
          .satisfies(error -> assertThat(((CoverLetterAiException) error).code()).isEqualTo(code));
    }
  }
}
