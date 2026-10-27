package com.jobis.api.favorite;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.posting.PostingCatalog;
import com.jobis.api.posting.PostingCatalogUnavailableException;
import com.jobis.api.posting.PostingSummary;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:favorites;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:favorite-test-schema.sql"
    })
@AutoConfigureMockMvc
class FavoriteIntegrationTest {
  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired FavoriteService service;
  @MockitoBean PostingCatalog catalog;
  private final PostingSummary posting =
      new PostingSummary(
          "source-101", "시험기업", "개발자 채용", Instant.parse("2026-10-30T14:59:00Z"), false);

  @BeforeEach
  void setup() {
    jdbc.update("DELETE FROM job_posting_bookmark");
    jdbc.update("DELETE FROM app_member");
    for (long id : new long[] {1, 2})
      jdbc.update(
          """
          INSERT INTO app_member (id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
          VALUES (?, ?, ?, 'USER', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          """,
          id,
          id + "@example.com",
          "회원" + id);
    when(catalog.all()).thenReturn(Map.of(posting.id(), posting));
  }

  RequestPostProcessor owner(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.com", "회원" + id, "USER"), null, List.of()));
  }

  @Test
  void persistsAndRestoresPerAccountWithoutClientMemberId() throws Exception {
    mvc.perform(put("/api/v1/favorites/source-101?memberId=2").with(owner(1)).with(csrf()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.title").value("개발자 채용"));
    mvc.perform(get("/api/v1/favorites").with(owner(1)))
        .andExpect(jsonPath("$.total").value(1))
        .andExpect(jsonPath("$.items[0].postingId").value("source-101"));
    mvc.perform(get("/api/v1/favorites?memberId=1").with(owner(2)))
        .andExpect(jsonPath("$.total").value(0));
    mvc.perform(delete("/api/v1/favorites/source-101").with(owner(2)).with(csrf()))
        .andExpect(status().isNoContent());
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM job_posting_bookmark WHERE member_id=1", Long.class))
        .isEqualTo(1);
    mvc.perform(delete("/api/v1/favorites/source-101").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    mvc.perform(delete("/api/v1/favorites/source-101").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    mvc.perform(get("/api/v1/favorites").with(owner(1))).andExpect(jsonPath("$.total").value(0));
  }

  @Test
  void concurrentRetriesKeepOneFavoriteAndOriginalCreationTime() throws Exception {
    var first = service.put(1, posting.id());
    try (var executor = Executors.newFixedThreadPool(8)) {
      var futures =
          java.util.stream.IntStream.range(0, 16)
              .mapToObj(i -> executor.submit(() -> service.put(1, posting.id())))
              .toList();
      for (var future : futures) assertThat(future.get().createdAt()).isEqualTo(first.createdAt());
    }
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM job_posting_bookmark", Long.class))
        .isEqualTo(1);
  }

  @Test
  void unknownAndInvalidIdsDoNotSave() throws Exception {
    mvc.perform(put("/api/v1/favorites/missing").with(owner(1)).with(csrf()))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("POSTING_NOT_FOUND"));
    mvc.perform(put("/api/v1/favorites/" + "x".repeat(192)).with(owner(1)).with(csrf()))
        .andExpect(status().isBadRequest());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM job_posting_bookmark", Long.class))
        .isZero();
  }

  @Test
  void requiresSessionAndCsrf() throws Exception {
    mvc.perform(get("/api/v1/favorites")).andExpect(status().isUnauthorized());
    mvc.perform(put("/api/v1/favorites/source-101").with(csrf()))
        .andExpect(status().isUnauthorized());
    mvc.perform(put("/api/v1/favorites/source-101").with(owner(1)))
        .andExpect(status().isForbidden());
    mvc.perform(delete("/api/v1/favorites/source-101").with(owner(1)))
        .andExpect(status().isForbidden());
  }

  @Test
  void distinguishesDeletedPostingFromCatalogOutageAndAllowsRemoval() throws Exception {
    service.put(1, posting.id());
    when(catalog.all()).thenReturn(Map.of());
    mvc.perform(get("/api/v1/favorites").with(owner(1)))
        .andExpect(jsonPath("$.items[0].availability").value("DELETED"));
    when(catalog.all()).thenThrow(new PostingCatalogUnavailableException());
    mvc.perform(get("/api/v1/favorites").with(owner(1)))
        .andExpect(jsonPath("$.items[0].availability").value("UNAVAILABLE"));
    mvc.perform(put("/api/v1/favorites/new").with(owner(1)).with(csrf()))
        .andExpect(status().isServiceUnavailable());
    mvc.perform(delete("/api/v1/favorites/source-101").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    mvc.perform(get("/api/v1/favorites").with(owner(1))).andExpect(jsonPath("$.total").value(0));
  }

  @Test
  void currentMetadataReplacesSnapshotAndUnknownDeadlineStaysNull() throws Exception {
    service.put(1, posting.id());
    when(catalog.all())
        .thenReturn(
            Map.of(posting.id(), new PostingSummary(posting.id(), "변경기업", "수시채용", null, true)));
    mvc.perform(get("/api/v1/favorites").with(owner(1)))
        .andExpect(jsonPath("$.items[0].companyName").value("변경기업"))
        .andExpect(jsonPath("$.items[0].deadlineAt").isEmpty());
  }

  @Test
  void aliasRegistrationStoresCanonicalIdAndExposesBothDisplayKeys() throws Exception {
    var grouped =
        new PostingSummary(
            "source-101",
            "기업",
            "묶인 공고",
            posting.deadlineAt(),
            false,
            List.of("source-101", "old-202"));
    when(catalog.all()).thenReturn(Map.of("source-101", grouped, "old-202", grouped));
    mvc.perform(put("/api/v1/favorites/old-202").with(owner(1)).with(csrf()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.postingId").value("source-101"))
        .andExpect(jsonPath("$.postingAliases.length()").value(2));
    service.put(1, "source-101");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM job_posting_bookmark", Long.class))
        .isEqualTo(1);
  }

  @Test
  void previousAliasRemainsAvailableAndConcurrentCanonicalPutsDoNotDuplicate() throws Exception {
    var grouped =
        new PostingSummary(
            "source-101",
            "현재기업",
            "현재 공고",
            posting.deadlineAt(),
            false,
            List.of("source-101", "old-202"));
    when(catalog.all()).thenReturn(Map.of("source-101", grouped, "old-202", grouped));
    var created = Instant.parse("2026-10-26T00:00:00Z");
    for (long member : new long[] {1, 2}) {
      jdbc.update(
          """
          INSERT INTO job_posting_bookmark(member_id,posting_id,company_name,title,deadline_at,created_at)
          VALUES(?,'old-202','이전기업','이전 공고',NULL,?)
          """,
          member,
          Timestamp.from(created));
    }
    mvc.perform(get("/api/v1/favorites").with(owner(1)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].postingId").value("old-202"))
        .andExpect(jsonPath("$.items[0].title").value("현재 공고"))
        .andExpect(jsonPath("$.items[0].availability").value("AVAILABLE"))
        .andExpect(jsonPath("$.items[0].postingAliases[0]").value("source-101"));
    try (var executor = Executors.newFixedThreadPool(4)) {
      var futures =
          java.util.stream.IntStream.range(0, 8)
              .mapToObj(
                  i -> executor.submit(() -> service.put(1, i % 2 == 0 ? "source-101" : "old-202")))
              .toList();
      for (var future : futures) {
        assertThat(future.get().postingId()).isEqualTo("old-202");
        assertThat(future.get().createdAt()).isEqualTo(created);
      }
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM job_posting_bookmark WHERE member_id=1", Long.class))
        .isEqualTo(1);
    mvc.perform(delete("/api/v1/favorites/source-101").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM job_posting_bookmark WHERE member_id=1", Long.class))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM job_posting_bookmark WHERE member_id=2", Long.class))
        .isEqualTo(1);
    when(catalog.all()).thenThrow(new PostingCatalogUnavailableException());
    mvc.perform(get("/api/v1/favorites").with(owner(2)))
        .andExpect(jsonPath("$.items[0].postingId").value("old-202"))
        .andExpect(jsonPath("$.items[0].postingAliases[0]").value("old-202"));
    service.delete(2, "old-202");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM job_posting_bookmark", Long.class))
        .isZero();
  }
}
