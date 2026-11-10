package com.jobis.api.membership;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobis.api.auth.web.AuthenticatedMember;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;

/** 토스 키가 없으면 결제만 끄고 등급 비교는 그대로 보여 준다 (S15P31B103-342). */
@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:membership-no-payment;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:membership-test-schema.sql"
    })
@AutoConfigureMockMvc
class MembershipOrderNotConfiguredTest {
  @Autowired MockMvc mvc;

  @Test
  void plansStillShowButOrdersAreUnavailable() throws Exception {
    mvc.perform(get("/api/v1/membership/plans"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.paymentAvailable").value(false));
    mvc.perform(
            post("/api/v1/membership/orders")
                .with(
                    authentication(
                        new UsernamePasswordAuthenticationToken(
                            new AuthenticatedMember(1L, "1@example.test", "합성회원1", "USER"),
                            null,
                            List.of())))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"plan\":\"PLUS\"}"))
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.code").value("PAYMENT_NOT_CONFIGURED"));
  }
}
