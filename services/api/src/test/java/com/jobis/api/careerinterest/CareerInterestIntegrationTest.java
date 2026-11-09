package com.jobis.api.careerinterest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobis.api.auth.web.AuthenticatedMember;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:career-interest;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-interest-test-schema.sql"
    })
@AutoConfigureMockMvc
class CareerInterestIntegrationTest {
  private static final String API = "/api/v1/account/career-interests";

  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired ObjectMapper json;

  @BeforeEach
  void setup() {
    jdbc.update("DELETE FROM interest_company");
    jdbc.update("DELETE FROM interest_job_category");
    jdbc.update("DELETE FROM career_interest");
    jdbc.update("DELETE FROM app_member");
    for (long id : new long[] {1, 2, 3}) {
      jdbc.update(
          "INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at) "
              + "VALUES(?,?,?,?,'ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
          id,
          id + "@example.test",
          "합성" + id,
          id == 3 ? "ADMIN" : "USER");
    }
  }

  RequestPostProcessor member(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.test", "합성" + id, id == 3 ? "ADMIN" : "USER"),
            null,
            List.of()));
  }

  Map<String, Object> input(long owner, long revision) {
    Map<String, Object> input = new HashMap<>();
    input.put("expectedOwnerId", String.valueOf(owner));
    input.put("revision", revision);
    input.put("careerType", "EXPERIENCED");
    input.put("totalCareerYears", 4);
    input.put("jobCategories", List.of("연구개발·설계", "IT·인터넷"));
    input.put("companies", List.of("  삼성전자 ", "네이버   클라우드"));
    return input;
  }

  ResultActions save(long member, Map<String, Object> input) throws Exception {
    return mvc.perform(
        put(API)
            .with(member(member))
            .with(csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content(json.writeValueAsBytes(input)));
  }

  ResultActions read(long member) throws Exception {
    return mvc.perform(get(API).with(member(member)));
  }

  @Test
  void emptyBeforeFirstSaveAndSameValuesAfterFreshRead() throws Exception {
    read(1)
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.revision").value(0))
        .andExpect(jsonPath("$.careerType").doesNotExist())
        .andExpect(jsonPath("$.jobCategories.length()").value(0))
        .andExpect(jsonPath("$.companies.length()").value(0));

    save(1, input(1, 0))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.revision").value(1))
        .andExpect(jsonPath("$.ownerId").value("1"));

    read(1)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.revision").value(1))
        .andExpect(jsonPath("$.careerType").value("EXPERIENCED"))
        .andExpect(jsonPath("$.totalCareerYears").value(4))
        // 직무는 화면 목록 순서, 기업은 입력 순서이며 공백을 정리해 저장한다.
        .andExpect(jsonPath("$.jobCategories[0]").value("IT·인터넷"))
        .andExpect(jsonPath("$.jobCategories[1]").value("연구개발·설계"))
        .andExpect(jsonPath("$.companies[0]").value("삼성전자"))
        .andExpect(jsonPath("$.companies[1]").value("네이버 클라우드"));

    Map<String, Object> next = input(1, 1);
    next.put("careerType", "NEW");
    next.put("totalCareerYears", null);
    next.put("jobCategories", List.of());
    next.put("companies", List.of("카카오"));
    save(1, next).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(2));
    read(1)
        .andExpect(jsonPath("$.careerType").value("NEW"))
        .andExpect(jsonPath("$.totalCareerYears").doesNotExist())
        .andExpect(jsonPath("$.jobCategories.length()").value(0))
        .andExpect(jsonPath("$.companies.length()").value(1));
  }

  @Test
  void unchangedSaveKeepsRevision() throws Exception {
    save(1, input(1, 0)).andExpect(status().isOk());
    save(1, input(1, 1)).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(1));
  }

  @Test
  void eachMemberSeesOnlyOwnDataAndCannotSaveForAnotherAccount() throws Exception {
    save(1, input(1, 0)).andExpect(status().isOk());

    read(2)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownerId").value("2"))
        .andExpect(jsonPath("$.revision").value(0))
        .andExpect(jsonPath("$.companies.length()").value(0));
    // 다른 탭에서 계정이 바뀐 화면이 이전 회원 ID로 저장하는 경우
    save(2, input(1, 0)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ACCOUNT_CHANGED"));
    assertThat(count("career_interest", 2)).isZero();
    assertThat(count("interest_company", 1)).isEqualTo(2);
  }

  @Test
  void staleRevisionIsRejectedWithoutChangingSavedValues() throws Exception {
    save(1, input(1, 0)).andExpect(status().isOk());
    Map<String, Object> other = input(1, 1);
    other.put("companies", List.of("다른 탭 기업"));
    save(1, other).andExpect(status().isOk());

    Map<String, Object> stale = input(1, 1);
    stale.put("companies", List.of("늦은 저장"));
    save(1, stale)
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("CAREER_INTEREST_CONFLICT"));
    read(1).andExpect(jsonPath("$.revision").value(2)).andExpect(jsonPath("$.companies[0]").value("다른 탭 기업"));
  }

  @Test
  void invalidValuesAreRejected() throws Exception {
    Map<String, Object> unknownCategory = input(1, 0);
    unknownCategory.put("jobCategories", List.of("없는 직무"));
    expectBadRequest(unknownCategory, "CAREER_INTEREST_INVALID");

    Map<String, Object> duplicateCategory = input(1, 0);
    duplicateCategory.put("jobCategories", List.of("금융", "금융"));
    expectBadRequest(duplicateCategory, "CAREER_INTEREST_INVALID");

    Map<String, Object> newWithYears = input(1, 0);
    newWithYears.put("careerType", "NEW");
    expectBadRequest(newWithYears, "CAREER_INTEREST_INVALID");

    Map<String, Object> outOfRange = input(1, 0);
    outOfRange.put("totalCareerYears", 21);
    expectBadRequest(outOfRange, "CAREER_INTEREST_INVALID");

    Map<String, Object> unknownType = input(1, 0);
    unknownType.put("careerType", "INTERN");
    expectBadRequest(unknownType, "CAREER_INTEREST_INVALID");

    Map<String, Object> blankCompany = input(1, 0);
    blankCompany.put("companies", List.of("   "));
    expectBadRequest(blankCompany, "CAREER_INTEREST_INVALID");

    Map<String, Object> duplicateCompany = input(1, 0);
    duplicateCompany.put("companies", List.of("Naver", " naver  "));
    expectBadRequest(duplicateCompany, "INTEREST_COMPANY_DUPLICATE");

    List<String> many = new ArrayList<>();
    for (int i = 0; i < 21; i++) many.add("기업" + i);
    Map<String, Object> tooMany = input(1, 0);
    tooMany.put("companies", many);
    expectBadRequest(tooMany, "INTEREST_COMPANY_LIMIT");

    assertThat(count("career_interest", 1)).isZero();
  }

  @Test
  void adminGuestAndMissingCsrfAreRejected() throws Exception {
    read(3).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_FEATURE_NOT_ALLOWED"));
    save(3, input(3, 0)).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_FEATURE_NOT_ALLOWED"));
    mvc.perform(get(API)).andExpect(status().isUnauthorized());
    mvc.perform(
            put(API)
                .with(member(1))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(input(1, 0))))
        .andExpect(status().isForbidden());
    assertThat(count("career_interest", 1)).isZero();
  }

  private void expectBadRequest(Map<String, Object> input, String code) throws Exception {
    save(1, input).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value(code));
  }

  private int count(String table, long member) {
    return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE member_id=?", Integer.class, member);
  }
}
