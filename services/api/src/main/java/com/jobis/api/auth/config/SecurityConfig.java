package com.jobis.api.auth.config;

import com.jobis.api.auth.security.PasswordChangeRequiredFilter;
import com.jobis.api.auth.security.SessionAuthenticationFilter;
import com.jobis.api.common.api.ApiError;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import tools.jackson.databind.ObjectMapper;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

  @Bean
  SecurityFilterChain securityFilterChain(
      HttpSecurity http,
      SessionAuthenticationFilter sessionAuthenticationFilter,
      AuthProperties properties,
      ObjectMapper objectMapper)
      throws Exception {
    CookieCsrfTokenRepository csrfRepository = new CookieCsrfTokenRepository();
    csrfRepository.setCookieName(properties.csrfCookieName());
    csrfRepository.setHeaderName("X-XSRF-TOKEN");
    csrfRepository.setCookiePath("/");
    csrfRepository.setCookieCustomizer(
        builder ->
            builder
                .secure(properties.cookieSecure())
                .sameSite(properties.cookieSameSite()));

    CsrfTokenRequestAttributeHandler csrfRequestHandler = new CsrfTokenRequestAttributeHandler();
    csrfRequestHandler.setCsrfRequestAttributeName(null);

    http.cors(Customizer.withDefaults())
        .csrf(
            csrf ->
                csrf.csrfTokenRepository(csrfRepository)
                    .csrfTokenRequestHandler(csrfRequestHandler))
        // DB 세션 쿠키는 매 요청 검증한다. 이를 매번 '새 로그인'으로 처리하면 CSRF가 바뀐다.
        .sessionManagement(AbstractHttpConfigurer::disable)
        .securityContext(context -> context.securityContextRepository(new RequestAttributeSecurityContextRepository()))
        .requestCache(cache -> cache.requestCache(new NullRequestCache()))
        .formLogin(form -> form.disable())
        .httpBasic(basic -> basic.disable())
        .logout(logout -> logout.disable())
        .authorizeHttpRequests(
            authorize ->
                authorize
                    .requestMatchers(
                        HttpMethod.GET,
                        "/api/v1/auth/csrf",
                        "/actuator/health",
                        "/actuator/info")
                    .permitAll()
                    .requestMatchers(
                        HttpMethod.POST,
                        "/api/v1/auth/signup",
                        "/api/v1/auth/signup/email-verification/request",
                        "/api/v1/auth/signup/email-verification/confirm",
                        "/api/v1/auth/login",
                        "/api/v1/auth/google",
                        "/api/v1/auth/password-reset/request",
                        "/api/v1/auth/password-reset/confirm",
                        "/api/v1/auth/find-email",
                        "/api/v1/admin/auth/login",
                        "/api/v1/account/email-verification/confirm")
                    .permitAll()
                    // 비로그인 커뮤니티 미리보기. 상위 4개 제한은 서비스에서 건다.
                    .requestMatchers(
                        HttpMethod.GET,
                        "/api/v1/community/posts",
                        "/api/v1/community/posts/popular")
                    .permitAll()
                    // 게시된 공지·FAQ는 로그인 없이 본다. 초안·예약·숨김은 서비스에서 거른다.
                    .requestMatchers(
                        HttpMethod.GET, "/api/v1/notices", "/api/v1/notices/*", "/api/v1/faqs")
                    .permitAll()
                    // 등급 비교(한도·가격·기간)는 로그인 전에도 본다. 주문·승인은 로그인 회원만 한다 (WF-MEM-02).
                    .requestMatchers(HttpMethod.GET, "/api/v1/membership/plans")
                    .permitAll()
                    // 관리자 계정 관리는 최고 관리자만 한다 (ADR-0090).
                    .requestMatchers("/api/v1/admin/accounts", "/api/v1/admin/accounts/**")
                    .hasRole("SUPER_ADMIN")
                    // 개인정보 조회 기록 점검도 최고 관리자만 한다 (ADR-0088).
                    .requestMatchers(
                        "/api/v1/admin/privacy-access-logs", "/api/v1/admin/privacy-access-logs/**")
                    .hasRole("SUPER_ADMIN")
                    // 관리자 화면을 숨기는 것과 별개로 서버에서 매 요청 관리자 역할을 검사한다 (WF-ADM-01).
                    .requestMatchers("/api/v1/admin/**")
                    .hasRole("ADMIN")
                    .anyRequest()
                    .authenticated())
        .exceptionHandling(
            exceptions ->
                exceptions
                    .authenticationEntryPoint(
                        (request, response, exception) ->
                            writeError(
                                response,
                                objectMapper,
                                HttpStatus.UNAUTHORIZED,
                                "AUTHENTICATION_REQUIRED",
                                "로그인이 필요합니다."))
                    .accessDeniedHandler(
                        (request, response, exception) ->
                            writeError(
                                response,
                                objectMapper,
                                HttpStatus.FORBIDDEN,
                                "ACCESS_DENIED",
                                "접근 권한이 없습니다.")))
        .addFilterBefore(sessionAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
        .addFilterAfter(
            new PasswordChangeRequiredFilter(objectMapper), SessionAuthenticationFilter.class);

    return http.build();
  }

  @Bean
  CorsConfigurationSource corsConfigurationSource(AuthProperties properties) {
    CorsConfiguration configuration = new CorsConfiguration();
    configuration.setAllowedOrigins(properties.allowedOrigins());
    configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
    configuration.setAllowedHeaders(List.of("Content-Type", "X-XSRF-TOKEN"));
    configuration.setAllowCredentials(true);
    configuration.setMaxAge(3600L);

    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/**", configuration);
    return source;
  }

  @Bean
  PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder(12);
  }

  @Bean
  Clock clock() {
    return Clock.systemUTC();
  }

  private static void writeError(
      jakarta.servlet.http.HttpServletResponse response,
      ObjectMapper objectMapper,
      HttpStatus status,
      String code,
      String message)
      throws IOException {
    response.setStatus(status.value());
    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
    response.setCharacterEncoding(StandardCharsets.UTF_8.name());
    objectMapper.writeValue(response.getWriter(), ApiError.of(code, message));
  }
}
