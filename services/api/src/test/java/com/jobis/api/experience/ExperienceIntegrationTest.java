package com.jobis.api.experience;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jobis.api.auth.web.AuthenticatedMember;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:experience;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql"
    })
@AutoConfigureMockMvc
class ExperienceIntegrationTest {
  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;

  @BeforeEach
  void setup() {
    jdbc.update("DELETE FROM experience_skill");
    jdbc.update("DELETE FROM experience");
    jdbc.update("DELETE FROM app_member");
    for (long id : new long[] {1, 2}) {
      jdbc.update(
          """
          INSERT INTO app_member (id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
          VALUES (?, ?, ?, 'USER', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          """,
          id,
          id + "@example.com",
          "회원" + id);
    }
  }

  RequestPostProcessor owner(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.com", "회원" + id, "USER"), null, List.of()));
  }

  String body(UUID id, long revision, String content) {
    return """
    {"id":"%s","title":"배포 개선 경험","content":"%s","role":"백엔드",
     "action":"자동화","result":"배포 절차 단축","skills":["Java","Docker"],
     "startYm":"2026-01-01","endYm":"2026-02-01","revision":%d}
    """
        .formatted(id, content, revision);
  }

  void create(UUID id) throws Exception {
    mvc.perform(
            post("/api/v1/experiences")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(id, 0, "원본 경험")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.revision").value(0));
  }

  @Test
  void storesTwentyIndependentExperiencesAndRetriesWithoutDuplicates() throws Exception {
    for (int i = 0; i < 20; i++) create(UUID.randomUUID());
    mvc.perform(get("/api/v1/experiences").with(owner(1)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(20));
    UUID id = UUID.randomUUID();
    create(id);
    create(id);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM experience", Long.class)).isEqualTo(21);
    mvc.perform(get("/api/v1/experiences/" + id).with(owner(1)))
        .andExpect(jsonPath("$.content").value("원본 경험"))
        .andExpect(jsonPath("$.skills.length()").value(2));
  }

  @Test
  void rejectsOtherAccountsAndUnauthenticatedReads() throws Exception {
    UUID id = UUID.randomUUID();
    create(id);
    mvc.perform(get("/api/v1/experiences/" + id)).andExpect(status().isUnauthorized());
    mvc.perform(get("/api/v1/experiences").with(owner(2)))
        .andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get("/api/v1/experiences/" + id).with(owner(2))).andExpect(status().isNotFound());
    mvc.perform(
            patch("/api/v1/experiences/" + id)
                .with(owner(2))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(id, 0, "타인 수정")))
        .andExpect(status().isNotFound());
    mvc.perform(delete("/api/v1/experiences/" + id + "?revision=0").with(owner(2)).with(csrf()))
        .andExpect(status().isNotFound());
  }

  @Test
  void rejectsStaleUpdatesAndDeletesWithoutOverwriting() throws Exception {
    UUID id = UUID.randomUUID();
    create(id);
    mvc.perform(
            patch("/api/v1/experiences/" + id)
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(id, 0, "수정한 경험")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.revision").value(1));
    mvc.perform(
            patch("/api/v1/experiences/" + id)
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(id, 0, "오래된 경험")))
        .andExpect(status().isConflict());
    mvc.perform(delete("/api/v1/experiences/" + id + "?revision=0").with(owner(1)).with(csrf()))
        .andExpect(status().isConflict());
    mvc.perform(get("/api/v1/experiences/" + id).with(owner(1)))
        .andExpect(jsonPath("$.content").value("수정한 경험"));
    mvc.perform(delete("/api/v1/experiences/" + id + "?revision=1").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    mvc.perform(get("/api/v1/experiences/" + id).with(owner(1))).andExpect(status().isNotFound());
    mvc.perform(get("/api/v1/experiences").with(owner(1)))
        .andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void storesDayPrecisionAndRejectsReversedDatesWithinMonth() throws Exception {
    UUID id = UUID.randomUUID();
    String input = body(id, 0, "경험")
        .replace("2026-01-01", "2026-10-15")
        .replace("2026-02-01", "2026-10-27");
    mvc.perform(post("/api/v1/experiences").with(owner(1)).with(csrf())
            .contentType(MediaType.APPLICATION_JSON).content(input))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.startYm").value("2026-10-15"))
        .andExpect(jsonPath("$.endYm").value("2026-10-27"));
    mvc.perform(get("/api/v1/experiences/" + id).with(owner(1)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.startYm").value("2026-10-15"))
        .andExpect(jsonPath("$.endYm").value("2026-10-27"));
    mvc.perform(patch("/api/v1/experiences/" + id).with(owner(1)).with(csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content(body(id, 0, "경험")
                .replace("2026-01-01", "2026-10-27")
                .replace("2026-02-01", "2026-10-15")))
        .andExpect(status().isBadRequest());
  }

  @Test
  void validatesFieldsPeriodAndCsrf() throws Exception {
    UUID id = UUID.randomUUID();
    mvc.perform(
            post("/api/v1/experiences")
                .with(owner(1))
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(id, 0, "경험")))
        .andExpect(status().isForbidden());
    mvc.perform(
            post("/api/v1/experiences")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(id, 0, "   ")))
        .andExpect(status().isBadRequest());
    mvc.perform(
            post("/api/v1/experiences")
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(id, 0, "경험").replace("2026-02-01", "2025-01-01")))
        .andExpect(status().isBadRequest());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM experience", Long.class)).isZero();
  }
}
