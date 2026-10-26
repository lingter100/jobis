package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:formobservation;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "FORM_OBSERVATION_TOKEN=synthetic-only-form-store-token-1234567890"
})
@AutoConfigureMockMvc
class FormObservationIntegrationTest {
  static final String TOKEN = "Bearer synthetic-only-form-store-token-1234567890";
  static final String PATH = "/internal/application-form-observations";
  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired FormObservationStore store;
  byte[] payload;
  String id;

  @BeforeEach
  void setup() throws Exception {
    jdbc.execute("""
        CREATE TABLE IF NOT EXISTS application_form_observation (
        observation_id VARCHAR(64) PRIMARY KEY, source_key VARCHAR(200) NOT NULL,
        form_revision VARCHAR(64) NOT NULL, observed_at TIMESTAMP NOT NULL,
        payload CLOB NOT NULL, created_at TIMESTAMP NOT NULL)
        """);
    jdbc.update("DELETE FROM application_form_observation");
    try (var input = getClass().getResourceAsStream("/form-observation.synthetic.json")) {
      payload = input.readAllBytes();
    }
    id = (String) FormObservationValidator.read(new String(payload, StandardCharsets.UTF_8)).get("observation_sha256");
  }

  MockHttpServletRequestBuilder request() {
    return post(PATH).header("Authorization", TOKEN).header("Idempotency-Key", id)
        .contentType(MediaType.APPLICATION_JSON).content(payload);
  }

  @Test
  void storesPythonContractAndReadsSameObjectWithoutDuplicateRows() throws Exception {
    for (int n = 0; n < 2; n++) mvc.perform(request()).andExpect(status().isCreated())
        .andExpect(jsonPath("$.observationId").value(id));
    mvc.perform(get(PATH + "/" + id).header("Authorization", TOKEN))
        .andExpect(status().isOk()).andExpect(jsonPath("$.observation.observation_sha256").value(id))
        .andExpect(jsonPath("$.observation.review_approved").value(false))
        .andExpect(jsonPath("$.observation.questions[0].label").value("관심 분야 😀\n설명"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_observation", Long.class)).isEqualTo(1);
  }

  @Test
  void concurrentRetriesKeepOneOriginal() throws Exception {
    try (var executor = Executors.newFixedThreadPool(4)) {
      List<Callable<Map<String, Object>>> jobs = new ArrayList<>();
      for (int n = 0; n < 8; n++) jobs.add(() -> store.save(payload, id));
      for (var result : executor.invokeAll(jobs)) assertThat(result.get().get("observationId")).isEqualTo(id);
    }
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_observation", Long.class)).isEqualTo(1);
  }

  @Test
  void blocksMissingWrongAndBrowserCredentialsWithoutChangingUserAuthentication() throws Exception {
    mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isUnauthorized());
    mvc.perform(post(PATH).header("Authorization", "Bearer wrong")).andExpect(status().isUnauthorized());
    mvc.perform(request().header("Origin", "https://browser.example")).andExpect(status().isForbidden());
    mvc.perform(get(PATH + "/" + id)).andExpect(status().isUnauthorized());
    mvc.perform(get("/api/v1/experiences").header("Authorization", TOKEN)).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("{}"))
        .andExpect(status().isForbidden());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_observation", Long.class)).isZero();
  }

  @Test
  void rejectsHashTamperingOversizeAndDuplicateJsonProperties() throws Exception {
    mvc.perform(request().content(new String(payload, StandardCharsets.UTF_8).replace("관심 분야", "다른 분야")))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("FORM_OBSERVATION_INVALID"));
    mvc.perform(request().content(new byte[2_000_001])).andExpect(status().isPayloadTooLarge());
    mvc.perform(request().content("{\"x\":1,\"x\":2}")).andExpect(status().isBadRequest());
    mvc.perform(get(PATH + "/" + "0".repeat(64)).header("Authorization", TOKEN)).andExpect(status().isNotFound());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_observation", Long.class)).isZero();
  }

  @Test
  void changedOriginalUnderSameKeyIsNeverOverwritten() throws Exception {
    mvc.perform(request()).andExpect(status().isCreated());
    jdbc.update("UPDATE application_form_observation SET payload=? WHERE observation_id=?", "{}", id);
    mvc.perform(request()).andExpect(status().isConflict());
    assertThat(jdbc.queryForObject("SELECT payload FROM application_form_observation WHERE observation_id=?",
        String.class, id)).isEqualTo("{}");
  }

  @Test
  void validatesCrossLanguageDigestAndRejectsFalseApprovals() {
    var valid = FormObservationValidator.validate(payload, id, Instant.parse("2026-10-26T05:00:00Z"));
    assertThat(valid.id()).isEqualTo(id);
    assertThat(valid.canonical()).contains("😀");
    byte[] changed = new String(payload, StandardCharsets.UTF_8).replace("\"review_approved\": false",
        "\"review_approved\": true").getBytes(StandardCharsets.UTF_8);
    org.assertj.core.api.Assertions.assertThatThrownBy(() ->
        FormObservationValidator.validate(changed, id, Instant.parse("2026-10-26T05:00:00Z")))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
