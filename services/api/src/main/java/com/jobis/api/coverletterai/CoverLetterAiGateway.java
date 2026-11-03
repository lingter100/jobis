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
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
  }

  public CoverLetterAiResult generate(Request body) {
    if (token.length() < 32) throw CoverLetterAiException.notConfigured();
    try {
      var request =
          HttpRequest.newBuilder(endpoint)
              .timeout(Duration.ofSeconds(80))
              .header("Authorization", "Bearer " + token)
              .header("Content-Type", "application/json")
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
    if (status == 401 || status == 429) {
      return status == 401
          ? CoverLetterAiException.notConfigured()
          : CoverLetterAiException.rateLimited();
    }
    if (status == 503) {
      try {
        String detail = mapper.readTree(body).path("detail").asString("");
        if ("COVER_LETTER_AI_NOT_CONFIGURED".equals(detail)) {
          return CoverLetterAiException.notConfigured();
        }
      } catch (Exception ignored) {
        // 외부 오류 본문은 사용자나 로그에 전달하지 않고 상태 코드만 사용한다.
      }
      return CoverLetterAiException.unavailable();
    }
    return CoverLetterAiException.invalidOutput();
  }

  public record Request(
      String question,
      String jobContext,
      int maxLength,
      String mode,
      String currentAnswer,
      List<Experience> experiences) {}

  public record Experience(
      String id,
      String title,
      String content,
      String role,
      String action,
      String result,
      List<String> skills) {}
}
