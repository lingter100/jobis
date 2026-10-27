package com.jobis.api.formobservation;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.json.JsonMapper;

/** Python 관찰 계약의 저장 경계 검증. 해시 통과를 의미 검수로 승격하지 않는다. */
final class FormObservationValidator {
  static final int MAX_BYTES = 2_000_000;
  private static final JsonMapper JSON = JsonMapper.builder()
      .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).build();
  private static final Set<String> REVISION_KEYS = Set.of("contract_version", "platform", "source_key",
      "application_url", "scope", "visibility", "coverage", "status", "unread_reasons", "documents", "questions");

  record Validated(String id, String source, String revision, Instant observedAt,
                   String canonical, Map<String, Object> value) {}

  static Validated validate(byte[] bytes, String key, Instant now) {
    require(bytes.length <= MAX_BYTES);
    Map<String, Object> data = object(JSON.readValue(bytes, Map.class));
    keys(data, "contract_version", "platform", "source_key", "application_url", "observed_at", "status", "scope",
        "visibility", "coverage", "unread_reasons", "documents", "questions", "form_revision", "observation_sha256",
        "central_binding", "review_approved", "no_questions_confirmed", "drafting_authorized", "submission_authorized");
    eq(data, "contract_version", "application-form-observation.v1");
    eq(data, "platform", "greenhouse"); eq(data, "scope", "application_form");
    eq(data, "visibility", "public"); eq(data, "coverage", "initial_public_form_only");
    require(data.get("central_binding") == null);
    for (String flag : List.of("review_approved", "no_questions_confirmed", "drafting_authorized", "submission_authorized"))
      require(Boolean.FALSE.equals(data.get(flag)));
    one(data.get("status"), "observed", "needs_review", "needs_auth", "blocked", "unavailable");
    String source = string(data.get("source_key"), 1, 200);
    require(source.matches("greenhouse:[A-Za-z0-9_-]{1,80}:[1-9][0-9]{0,19}"));
    String[] parts = source.split(":");
    eq(data, "application_url", "https://job-boards.greenhouse.io/" + parts[1] + "/jobs/" + parts[2]);
    Instant observed = OffsetDateTime.parse(string(data.get("observed_at"), 1, 80)).toInstant();
    require(!observed.isAfter(now.plusSeconds(300)));
    List<?> reasons = array(data.get("unread_reasons"), 1, 32);
    reasons.forEach(reason -> string(reason, 1, 200));
    Map<String, String> documents = new HashMap<>();
    for (Object raw : array(data.get("documents"), 0, 3)) {
      Map<String, Object> doc = object(raw); keys(doc, "document_id", "text", "sha256");
      String id = string(doc.get("document_id"), 1, 200);
      String text = string(doc.get("text"), 0, 200_000);
      require(documents.put(id, text) == null);
      require(hash(text).equals(doc.get("sha256")));
    }
    Set<String> questionIds = new HashSet<>();
    for (Object raw : array(data.get("questions"), 0, 256)) {
      Map<String, Object> q = object(raw);
      keys(q, "question_ref", "label", "description", "required", "category", "controls", "answer_rule", "kind",
          "evidence_document", "start", "end", "quote");
      require(questionIds.add(string(q.get("question_ref"), 1, 200)));
      String label = string(q.get("label"), 1, 8000);
      string(q.get("description"), 0, 8000); bool(q.get("required"));
      one(q.get("category"), "questions", "location_questions", "compliance");
      one(q.get("kind"), "long_text", "short_text", "attachment_or_text", "choice", "hidden", "other");
      List<?> controls = array(q.get("controls"), 1, 16);
      eq(q, "answer_rule", controls.size() > 1 ? "at_least_one" : "single");
      Set<String> names = new HashSet<>();
      for (Object rawControl : controls) {
        Map<String, Object> c = object(rawControl);
        keys(c, "name", "type", "choices", "page_match", "html_maxlength", "page_required");
        require(names.add(string(c.get("name"), 1, 200)));
        one(c.get("type"), "input_text", "input_hidden", "input_file", "textarea",
            "multi_value_single_select", "multi_value_multi_select");
        one(c.get("page_match"), "matched", "missing", "mismatch", "alternative_not_opened", "hidden");
        if (c.get("html_maxlength") != null) integer(c.get("html_maxlength"), 0, 1_000_000);
        if (c.get("page_required") != null) bool(c.get("page_required"));
        if ("matched".equals(c.get("page_match"))) require(q.get("required").equals(c.get("page_required")));
        for (Object rawChoice : array(c.get("choices"), 0, 512)) {
          Map<String, Object> choice = object(rawChoice); keys(choice, "label", "value");
          string(choice.get("label"), 0, 8000);
          Object value = choice.get("value");
          require(value instanceof String || value instanceof Integer || value instanceof Long);
          if (value instanceof String) string(value, 0, 8000);
        }
      }
      String text = documents.get(string(q.get("evidence_document"), 1, 200));
      require(text != null);
      int count = text.codePointCount(0, text.length());
      int start = integer(q.get("start"), 0, count), end = integer(q.get("end"), 1, count);
      require(end > start && label.equals(q.get("quote")));
      require(text.substring(text.offsetByCodePoints(0, start), text.offsetByCodePoints(0, end)).equals(label));
    }
    String id = string(data.get("observation_sha256"), 64, 64);
    require(id.matches("[0-9a-f]{64}") && id.equals(key));
    Map<String, Object> revision = new TreeMap<>();
    REVISION_KEYS.forEach(k -> revision.put(k, data.get(k)));
    require(hash(canonical(revision)).equals(data.get("form_revision")));
    Map<String, Object> unsigned = new TreeMap<>(data); unsigned.remove("observation_sha256");
    require(hash(canonical(unsigned)).equals(id));
    return new Validated(id, source, (String) data.get("form_revision"), observed, canonical(data), data);
  }

  static Map<String, Object> read(String stored) { return object(JSON.readValue(stored, Map.class)); }

  static String canonical(Object value) {
    if (value == null) return "null";
    if (value instanceof String text) {
      StringBuilder out = new StringBuilder("\"");
      for (int i = 0; i < text.length(); i++) {
        char c = text.charAt(i);
        switch (c) {
          case '"' -> out.append("\\\""); case '\\' -> out.append("\\\\");
          case '\b' -> out.append("\\b"); case '\f' -> out.append("\\f");
          case '\n' -> out.append("\\n"); case '\r' -> out.append("\\r"); case '\t' -> out.append("\\t");
          default -> { if (c < 32) out.append(String.format("\\u%04x", (int) c)); else out.append(c); }
        }
      }
      return out.append('"').toString();
    }
    if (value instanceof Boolean || value instanceof Integer || value instanceof Long) return value.toString();
    if (value instanceof List<?> list) {
      List<String> items = new ArrayList<>(); list.forEach(v -> items.add(canonical(v)));
      return "[" + String.join(",", items) + "]";
    }
    Map<String, Object> map = new TreeMap<>(object(value));
    List<String> items = new ArrayList<>();
    map.forEach((k, v) -> items.add(canonical(k) + ":" + canonical(v)));
    return "{" + String.join(",", items) + "}";
  }

  static String hash(String text) {
    try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8))); }
    catch (java.security.NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> object(Object value) {
    require(value instanceof Map<?, ?>); return (Map<String, Object>) value;
  }
  private static void keys(Map<String, Object> map, String... expected) { require(map.keySet().equals(Set.of(expected))); }
  private static void eq(Map<String, Object> map, String key, Object value) { require(value.equals(map.get(key))); }
  private static void one(Object value, String... allowed) { require(value instanceof String && Set.of(allowed).contains(value)); }
  private static List<?> array(Object value, int min, int max) {
    require(value instanceof List<?>); List<?> list = (List<?>) value;
    require(list.size() >= min && list.size() <= max); return list;
  }
  private static String string(Object value, int min, int max) {
    require(value instanceof String); String s = (String) value;
    require(s.codePointCount(0, s.length()) >= min && s.codePointCount(0, s.length()) <= max);
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (Character.isHighSurrogate(c)) require(++i < s.length() && Character.isLowSurrogate(s.charAt(i)));
      else require(!Character.isLowSurrogate(c));
    }
    return s;
  }
  private static int integer(Object value, int min, int max) {
    require(value instanceof Integer || value instanceof Long);
    long number = ((Number) value).longValue(); require(number >= min && number <= max); return (int) number;
  }
  private static void bool(Object value) { require(value instanceof Boolean); }
  private static void require(boolean condition) { if (!condition) throw new IllegalArgumentException("관찰 계약 오류"); }
}
