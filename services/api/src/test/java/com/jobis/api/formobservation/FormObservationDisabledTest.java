package com.jobis.api.formobservation;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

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
}
