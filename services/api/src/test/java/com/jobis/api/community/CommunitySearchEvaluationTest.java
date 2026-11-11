package com.jobis.api.community;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.ObjectMapper;

/**
 * EXP-0175 검색 품질 측정 (S15P31B103-288). 합성 글 12개와 고정 검색어 20개로 범주별 성공률·재현율·정밀도와 주제 제안 적중률을 잰다. 판정을
 * 하지 않는 측정용이며 결과는 target/search-eval/result.json과 표준 출력(SEARCH_EVAL)에 남긴다. 기준선과 변경 후를 같은 코드로 잰다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class CommunitySearchEvaluationTest {

  /** 글 키 → {제목, 본문, 주제(없으면 null)}. 개인정보·실제 글이 아닌 합성 자료다. */
  private static final Map<String, String[]> CORPUS = new LinkedHashMap<>();

  static {
    CORPUS.put("P1", new String[] {"사과 농장 면접 후기", "농장 체험형 면접이었어요", "면접"});
    CORPUS.put("P2", new String[] {"면접 후기 모음", "여러 회사 면접 정리", "면접"});
    CORPUS.put("P3", new String[] {"면접후기 공유합니다", "질문 위주로 적었어요", null});
    CORPUS.put("P4", new String[] {"자기소개서 첨삭 받았어요", "첨삭 전후 비교", "자소서"});
    CORPUS.put("P5", new String[] {"삼성전자 최종 합격", "합격 수기입니다", "삼성전자"});
    CORPUS.put("P6", new String[] {"Java 스터디 모집", "주 2회 온라인", null});
    CORPUS.put("P7", new String[] {"React 프로젝트 질문", "상태 관리가 어려워요", "코딩"});
    CORPUS.put("P8", new String[] {"코딩테스트 준비 방법", "하루 두 문제씩", "코딩테스트"});
    CORPUS.put("P9", new String[] {"카카오 인턴 후기", "인턴 3개월 회고", "카카오"});
    CORPUS.put("P10", new String[] {"포트폴리오 피드백 부탁", "디자인 포트폴리오", null});
    CORPUS.put("P11", new String[] {"spring boot 질문", "설정 오류", null});
    CORPUS.put("P12", new String[] {"자기 소개서 첫 문장", "첫 문장 고민", "자소서"});
  }

  /** 범주, 검색어, 관련 글 키, 기대 주제 제안(T 범주만) */
  private record Case(String category, String query, Set<String> relevant, String suggestion) {}

  private static final List<Case> CASES =
      List.of(
          new Case("N", "면접 후기", Set.of("P1", "P2", "P3"), null),
          new Case("N", "java", Set.of("P6"), null),
          new Case("N", "합격", Set.of("P5"), null),
          new Case("N", "후기", Set.of("P1", "P2", "P3", "P9"), null),
          new Case("S", "면접후기", Set.of("P1", "P2", "P3"), null),
          new Case("S", "코딩 테스트", Set.of("P8"), null),
          new Case("S", "자기소개서", Set.of("P4", "P12"), null),
          new Case("S", "자기 소개서", Set.of("P4", "P12"), null),
          new Case("S", "springboot", Set.of("P11"), null),
          new Case("K", "tkrhk", Set.of("P1"), null),
          new Case("K", "austjq", Set.of("P1", "P2", "P3"), null),
          new Case("K", "zkzkdh", Set.of("P9"), null),
          new Case("K", "vhxmvhffldh", Set.of("P10"), null),
          new Case("E", "ㅓㅁㅍㅁ", Set.of("P6"), null),
          new Case("E", "ㄱㄷㅁㅊㅅ", Set.of("P7"), null),
          new Case("E", "네갸ㅜㅎ", Set.of("P11"), null),
          new Case("T", "삼성잔자", Set.of(), "삼성전자"),
          new Case("T", "코딩태스트", Set.of(), "코딩테스트"),
          new Case("T", "자소소", Set.of(), "자소서"),
          new Case("T", "카카우", Set.of(), "카카오"));

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;
  @Autowired ObjectMapper json;

  private Cookie session;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    session = signup("eval@example.com", "재는 부엉이");
  }

  @AfterEach
  void cleanDatabase() {
    for (String table :
        new String[] {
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
          "app_member"
        }) {
      jdbcTemplate.update("DELETE FROM " + table);
    }
  }

  @Test
  @SuppressWarnings("unchecked")
  void measureSearchQuality() throws Exception {
    Map<Long, String> keyById = new HashMap<>();
    for (var entry : CORPUS.entrySet()) {
      String[] post = entry.getValue();
      keyById.put(createPost(post[0], post[1], post[2]), entry.getKey());
    }

    List<Map<String, Object>> rows = new ArrayList<>();
    for (Case c : CASES) {
      MvcResult result =
          mockMvc
              .perform(
                  get("/api/v1/community/posts/search")
                      .param("q", c.query())
                      .param("size", "20")
                      .cookie(session))
              .andExpect(status().isOk())
              .andReturn();
      String body = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
      List<Number> ids = JsonPath.read(body, "$.items[*].id");
      List<String> returned = ids.stream().map(id -> keyById.get(id.longValue())).toList();
      // 기준선 응답에는 제안 필드가 없다. 없으면 빈 목록으로 본다.
      List<String> suggestions =
          ((Map<String, Object>) JsonPath.read(body, "$")).containsKey("suggestions")
              ? JsonPath.read(body, "$.suggestions[*].name")
              : List.of();
      long hits = returned.stream().filter(c.relevant()::contains).count();
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("category", c.category());
      row.put("query", c.query());
      row.put("relevant", c.relevant().stream().sorted().toList());
      row.put("returned", returned);
      row.put(
          "success",
          c.suggestion() == null
              ? hits == c.relevant().size()
              : suggestions.contains(c.suggestion()));
      row.put("recall", c.relevant().isEmpty() ? null : (double) hits / c.relevant().size());
      row.put("precision", returned.isEmpty() ? null : (double) hits / returned.size());
      row.put("suggestions", suggestions);
      rows.add(row);
    }

    Map<String, Object> summary = new LinkedHashMap<>();
    for (String category : List.of("N", "S", "K", "E", "T")) {
      List<Map<String, Object>> inCategory =
          rows.stream().filter(row -> category.equals(row.get("category"))).toList();
      long success = inCategory.stream().filter(row -> (Boolean) row.get("success")).count();
      summary.put(category, success + "/" + inCategory.size());
    }
    summary.put("meanRecall", mean(rows, "recall"));
    summary.put("meanPrecision", mean(rows, "precision"));
    Map<String, Object> report = new LinkedHashMap<>();
    report.put("experiment", "EXP-0175");
    report.put("summary", summary);
    report.put("cases", rows);

    String text = json.writerWithDefaultPrettyPrinter().writeValueAsString(report);
    Path out = Path.of("target/search-eval/result.json");
    Files.createDirectories(out.getParent());
    Files.writeString(out, text, StandardCharsets.UTF_8);
    System.out.println("SEARCH_EVAL " + json.writeValueAsString(summary));
    assertThat(rows).hasSize(CASES.size());
  }

  private static Double mean(List<Map<String, Object>> rows, String field) {
    List<Double> values =
        rows.stream()
            .map(row -> (Double) row.get(field))
            .filter(value -> value != null)
            .toList();
    double sum = values.stream().mapToDouble(Double::doubleValue).sum();
    return values.isEmpty() ? null : Math.round(sum / values.size() * 1000) / 1000.0;
  }

  private long createPost(String title, String body, String topicName) throws Exception {
    String topic = topicName == null ? "null" : "\"%s\"".formatted(topicName);
    MvcResult result =
        mockMvc
            .perform(
                withCsrf(post("/api/v1/community/posts"))
                    .cookie(session)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        "{\"type\":\"NORMAL\",\"title\":\"%s\",\"body\":\"%s\",\"topicName\":%s}"
                            .formatted(title, body, topic)))
            .andExpect(status().isCreated())
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private Cookie signup(String email, String nickname) throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                withCsrf(post("/api/v1/auth/signup"))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {
                          "email": "%s",
                          "password": "safe-password1!",
                          "nickname": "%s",
                          "termsAgreed": true,
                          "privacyAgreed": true
                        }
                        """
                            .formatted(email, nickname)))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getCookie("JOBIS_SESSION");
  }

  private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request)
      throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return request.cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }
}
