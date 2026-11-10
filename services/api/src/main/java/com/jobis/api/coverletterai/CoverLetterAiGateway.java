package com.jobis.api.coverletterai;

import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
public class CoverLetterAiGateway {
  private static final int MAX_RESPONSE_BYTES = 256_000;
  private final URI endpoint;
  private final String token;
  private final ObjectMapper mapper;
  private final HttpClient client;

  public CoverLetterAiGateway(
      @Value("${COVER_LETTER_AI_URL:http://ai:24482}") String baseUrl,
      @Value("${COVER_LETTER_AI_INTERNAL_TOKEN:}") String token,
      ObjectMapper mapper) {
    this.endpoint =
        URI.create(baseUrl.replaceAll("/+$", "") + "/internal/cover-letter/generate");
    this.token = token;
    this.mapper = mapper;
    this.client =
        HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
  }

  public CoverLetterAiResult generate(Request body, String requestId) {
    if (token.length() < 32) throw CoverLetterAiException.notConfigured();
    try {
      var request =
          HttpRequest.newBuilder(endpoint)
              .timeout(Duration.ofSeconds(80))
              .header("Authorization", "Bearer " + token)
              .header("Content-Type", "application/json")
              .header("X-Request-ID", requestId)
              .POST(
                  HttpRequest.BodyPublishers.ofString(
                      mapper.writeValueAsString(body), StandardCharsets.UTF_8))
              .build();
      var response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream input = response.body()) {
        byte[] bytes = input.readNBytes(MAX_RESPONSE_BYTES + 1);
        if (bytes.length > MAX_RESPONSE_BYTES) throw CoverLetterAiException.invalidOutput();
        if (response.statusCode() != 200) throw providerFailure(response.statusCode(), bytes);
        try {
          return mapper.readValue(bytes, CoverLetterAiResult.class);
        } catch (Exception error) {
          throw CoverLetterAiException.invalidOutput();
        }
      }
    } catch (CoverLetterAiException error) {
      throw error;
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      throw CoverLetterAiException.unavailable();
    } catch (Exception error) {
      throw CoverLetterAiException.unavailable();
    }
  }

  private CoverLetterAiException providerFailure(int status, byte[] body) {
    String detail = "";
    try {
      detail = mapper.readTree(body).path("detail").asString("");
    } catch (Exception ignored) {
      // 내부 AI 응답 원문은 사용자나 로그에 전달하지 않고 알려진 코드만 해석한다.
    }
    return switch (detail) {
      case "COVER_LETTER_AI_NOT_CONFIGURED" -> CoverLetterAiException.notConfigured();
      case "COVER_LETTER_AI_UNAVAILABLE" -> CoverLetterAiException.unavailable();
      case "COVER_LETTER_AI_RATE_LIMITED" -> CoverLetterAiException.rateLimited();
      case "COVER_LETTER_AI_LENGTH_TARGET_NOT_MET" ->
          CoverLetterAiException.lengthTargetNotMet();
      case "COVER_LETTER_AI_JOB_CONTEXT_NOT_MET" ->
          CoverLetterAiException.jobContextNotMet();
      case "COVER_LETTER_AI_OUTPUT_TRUNCATED" -> CoverLetterAiException.outputTruncated();
      case "COVER_LETTER_AI_SCHEMA_MISMATCH" -> CoverLetterAiException.schemaMismatch();
      case "COVER_LETTER_AI_CONTENT_FILTERED" -> CoverLetterAiException.contentFiltered();
      case "COVER_LETTER_AI_PROVIDER_REJECTED" -> CoverLetterAiException.providerRejected();
      case "COVER_LETTER_AI_INVALID_REQUEST" -> CoverLetterAiException.invalidRequest();
      case "COVER_LETTER_AI_INTERNAL_ERROR" -> CoverLetterAiException.internalError();
      case "COVER_LETTER_AI_INVALID_OUTPUT" -> CoverLetterAiException.invalidOutput();
      default ->
          status == 401
              ? CoverLetterAiException.notConfigured()
              : status == 429
                  ? CoverLetterAiException.rateLimited()
                  : status == 503
                      ? CoverLetterAiException.unavailable()
                      : CoverLetterAiException.invalidOutput();
    };
  }

  public record Request(
      String question,
      String jobContext,
      JobPosting jobPosting,
      int maxLength,
      String mode,
      String currentAnswer,
      List<Experience> experiences) {}

  public record JobPosting(
      String postingId,
      String positionId,
      String companyName,
      String postingTitle,
      String positionTitle,
      String description,
      List<String> responsibilities,
      List<String> qualifications,
      List<String> preferredQualifications,
      List<String> keywords) {}

  public record Experience(
      String id,
      String title,
      String content,
      String role,
      String action,
      String result,
      List<String> skills) {}
}
