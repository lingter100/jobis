package com.jobis.api.formobservation;

import com.jobis.api.common.api.ApiError;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

/** 이 경로만 서버 토큰을 사용한다. 기존 회원 세션과 CSRF 설정은 변경하지 않는다. */
@Configuration
public class FormObservationSecurity {
  static final String PATH = "/internal/application-form-observations";

  @Bean
  @Order(1)
  SecurityFilterChain formObservationChain(
      HttpSecurity http, ObjectMapper mapper, @Value("${FORM_OBSERVATION_TOKEN:}") String token)
      throws Exception {
    http.securityMatcher(PATH, PATH + "/**")
        .csrf(csrf -> csrf.disable())
        .cors(cors -> cors.disable())
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .requestCache(cache -> cache.disable())
        .formLogin(form -> form.disable())
        .httpBasic(basic -> basic.disable())
        .logout(logout -> logout.disable())
        // 이 전용 체인의 필터가 모든 요청을 검사한다. 회원 세션은 권한을 주지 않는다.
        .authorizeHttpRequests(auth -> auth.anyRequest().permitAll())
        .addFilterBefore(new OncePerRequestFilter() {
          @Override
          protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
              FilterChain chain) throws IOException, ServletException {
            int status = 0;
            String code = "";
            if (token.length() < 32) {
              status = 503; code = "FORM_STORE_NOT_CONFIGURED";
            } else if (request.getHeader("Origin") != null) {
              status = 403; code = "FORM_STORE_SERVER_ONLY";
            } else {
              String header = request.getHeader("Authorization");
              if (header == null || !MessageDigest.isEqual(
                  ("Bearer " + token).getBytes(StandardCharsets.UTF_8),
                  header.getBytes(StandardCharsets.UTF_8))) {
                status = 401; code = "FORM_STORE_AUTH_REQUIRED";
              }
            }
            if (status != 0) {
              response.setStatus(status);
              response.setContentType("application/json");
              response.setCharacterEncoding(StandardCharsets.UTF_8.name());
              mapper.writeValue(response.getWriter(), ApiError.of(code, "내부 양식 저장 인증을 확인하세요."));
              return;
            }
            chain.doFilter(request, response);
          }
        }, UsernamePasswordAuthenticationFilter.class);
    return http.build();
  }
}
