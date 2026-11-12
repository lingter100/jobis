package com.jobis.api.coverletterai;

import com.jobis.api.posting.PostingCatalog;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.util.HtmlUtils;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 브라우저가 준 원문 대신 서버 설정 공고 저장소에서 실제 공고와 직무를 조회한다. */
@Component
public class CoverLetterPostingGateway {
  private static final int MAX_RESPONSE_BYTES = 8_000_000;
  private static final int MAX_DESCRIPTION_CODE_POINTS = 12_000;
  private static final Pattern SCRIPT_AND_STYLE =
      Pattern.compile("(?is)<(?:script|style)[^>]*>.*?</(?:script|style)>");
  private static final Pattern BLOCK_TAGS =
      Pattern.compile("(?i)</?(?:br|p|div|li|h[1-6]|tr|td|th|section|article)[^>]*>");
  private static final Pattern TAGS = Pattern.compile("(?s)<[^>]+>");
  private static final Pattern INLINE_SPACE = Pattern.compile("[\\t\\x0B\\f\\r ]+");
  private static final Pattern BLANK_LINES = Pattern.compile("\\n{3,}");

  private final String baseUrl;
  private final ObjectMapper mapper;
  private final HttpClient client;

  public CoverLetterPostingGateway(
      @Value("${POSTING_CATALOG_URL:http://ai:24482}") String baseUrl, ObjectMapper mapper) {
    this.baseUrl = baseUrl.replaceAll("/+$", "");
    this.mapper = mapper;
    this.client =
        HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
  }

  CoverLetterAiGateway.JobPosting load(String postingId, String positionId) {
    if (!PostingCatalog.validId(postingId)) throw CoverLetterAiException.postingNotFound();
    if (!PostingCatalog.validId(positionId)) throw CoverLetterAiException.positionNotFound();
    String encoded = URLEncoder.encode(postingId, StandardCharsets.UTF_8).replace("+", "%20");
    URI endpoint = URI.create(baseUrl + "/api/v1/job-postings/" + encoded);
    try {
      var request =
          HttpRequest.newBuilder(endpoint)
              .timeout(Duration.ofSeconds(10))
              .header("Accept", "application/json")
              .GET()
              .build();
      var response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream input = response.body()) {
        byte[] bytes = input.readNBytes(MAX_RESPONSE_BYTES + 1);
        if (response.statusCode() == 404) throw CoverLetterAiException.postingNotFound();
        if (response.statusCode() != 200 || bytes.length > MAX_RESPONSE_BYTES) {
          throw CoverLetterAiException.postingUnavailable();
        }
        return parse(mapper.readTree(bytes), positionId);
      }
    } catch (CoverLetterAiException error) {
      throw error;
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      throw CoverLetterAiException.postingUnavailable();
    } catch (Exception error) {
      throw CoverLetterAiException.postingUnavailable();
    }
  }

  private CoverLetterAiGateway.JobPosting parse(JsonNode posting, String positionId) {
    if (!posting.isObject() || !PostingCatalog.validId(posting.path("id").asString(""))) {
      throw CoverLetterAiException.postingUnavailable();
    }
    JsonNode positions = posting.path("positions");
    if (!positions.isArray()) throw CoverLetterAiException.postingUnavailable();
    JsonNode position = null;
    for (JsonNode candidate : positions) {
      if (positionId.equals(candidate.path("id").asString())) {
        position = candidate;
        break;
      }
    }
    if (position == null) throw CoverLetterAiException.positionNotFound();

    String description = "";
    if ("ok".equals(position.path("contentStatus").asString())) {
      description = clip(plainText(position.path("content").asString("")), MAX_DESCRIPTION_CODE_POINTS);
    }
    var responsibilities = textList(position.path("responsibilities"), 20, 1000);
    var qualifications = textList(position.path("qualifications"), 20, 1000);
    var preferred = textList(position.path("preferredQualifications"), 20, 1000);
    var keywords = new LinkedHashSet<String>();
    addTextList(keywords, posting.path("tags"), 20, 200);
    addText(keywords, position.path("category").asString(""), 200);
    addTextList(keywords, position.path("employmentTypes"), 20, 200);
    addText(keywords, position.path("employmentType").asString(""), 200);

    return new CoverLetterAiGateway.JobPosting(
        posting.path("id").asString(),
        positionId,
        display(posting, "companyName", "회사명 미표기", 300),
        display(posting, "title", "공고명 미표기", 500),
        display(position, "name", "직무명 미표기", 500),
        description,
        responsibilities,
        qualifications,
        preferred,
        List.copyOf(keywords));
  }

  private static String plainText(String html) {
    String withoutScripts = SCRIPT_AND_STYLE.matcher(html).replaceAll(" ");
    String withLines = BLOCK_TAGS.matcher(withoutScripts).replaceAll("\n");
    String text = HtmlUtils.htmlUnescape(TAGS.matcher(withLines).replaceAll(" "));
    var lines = new ArrayList<String>();
    for (String line : text.split("\\n")) {
      String normalized = INLINE_SPACE.matcher(line).replaceAll(" ").strip();
      if (!normalized.isEmpty()) lines.add(normalized);
    }
    return BLANK_LINES.matcher(String.join("\n", lines)).replaceAll("\n\n").strip();
  }

  private static List<String> textList(JsonNode values, int maxItems, int maxCodePoints) {
    var result = new LinkedHashSet<String>();
    addTextList(result, values, maxItems, maxCodePoints);
    return List.copyOf(result);
  }

  private static void addTextList(
      LinkedHashSet<String> result, JsonNode values, int maxItems, int maxCodePoints) {
    if (!values.isArray()) return;
    for (JsonNode value : values) {
      if (result.size() >= maxItems) break;
      addText(result, value.asString(""), maxCodePoints);
    }
  }

  private static void addText(
      LinkedHashSet<String> result, String value, int maxCodePoints) {
    String normalized = value == null ? "" : value.strip();
    if (!normalized.isEmpty()) result.add(clip(normalized, maxCodePoints));
  }

  private static String display(
      JsonNode row, String field, String fallback, int maxCodePoints) {
    String value = row.path(field).asString("").strip();
    return value.isEmpty() ? fallback : clip(value, maxCodePoints);
  }

  private static String clip(String value, int maxCodePoints) {
    if (value.codePointCount(0, value.length()) <= maxCodePoints) return value;
    return value.substring(0, value.offsetByCodePoints(0, maxCodePoints));
  }
}
