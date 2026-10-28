package com.jobis.api.formobservation;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import com.jobis.api.auth.web.AuthenticatedMember;
import java.util.List;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:formdisabled;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "FORM_OBSERVATION_TOKEN="
})
@AutoConfigureMockMvc
class FormObservationDisabledTest {
  @Autowired MockMvc mvc;

  @Test
  void missingServerSecretDisablesOnlyTheNewApi() throws Exception {
    mvc.perform(get("/internal/application-form-observations/" + "0".repeat(64)))
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.code").value("FORM_STORE_NOT_CONFIGURED"));
    mvc.perform(get("/actuator/health")).andExpect(status().isOk());
  }

  @Test
  void automaticRequestsAreDisabledWithoutExplicitConfiguration() throws Exception {
    mvc.perform(post("/api/v1/application-form-checks").with(csrf()).with(authentication(
        new UsernamePasswordAuthenticationToken(new AuthenticatedMember(1L,"synthetic@example.com","검증","USER"),null,List.of())))
        .contentType("application/json").content("{\"applicationUrl\":\"https://job-boards.greenhouse.io/synthetic/jobs/123\",\"purpose\":\"check\"}"))
        .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("FORM_CHECK_NOT_CONFIGURED"));
  }
}
