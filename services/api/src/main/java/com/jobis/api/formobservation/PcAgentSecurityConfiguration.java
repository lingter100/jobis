package com.jobis.api.formobservation;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;

/** 별도 Bearer 기기 경로만 분리한다. 기존 회원 API의 CSRF·권한 설정은 바꾸지 않는다. */
@Configuration
public class PcAgentSecurityConfiguration {
  @Bean @Order(1)
  SecurityFilterChain pcAgentChain(HttpSecurity http)throws Exception{
    return http.securityMatcher("/api/v1/pc-question-agent/**")
      .csrf(csrf->csrf.disable()).cors(cors->cors.disable())
      .sessionManagement(s->s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
      .formLogin(f->f.disable()).httpBasic(b->b.disable()).logout(l->l.disable())
      .authorizeHttpRequests(a->a.anyRequest().permitAll()).build();
  }
}
