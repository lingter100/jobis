package com.jobis.api.auth.security;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

/**
 * 발급한 초기 비밀번호를 바꾸기 전에는 비밀번호 변경에 필요한 요청만 허용한다 (ADR-0072). 화면에서 막는 것과 별개로 서버에서 막아 초기
 * 비밀번호만으로 관리 기능을 쓰지 못하게 한다.
 */
public class PasswordChangeRequiredFilter extends OncePerRequestFilter {

  private static final Set<String> ALLOWED =
      Set.of(
          "GET /api/v1/auth/csrf",
          "GET /api/v1/auth/me",
          "POST /api/v1/auth/logout",
          "POST /api/v1/admin/auth/password");

  private final ObjectMapper objectMapper;

  public PasswordChangeRequiredFilter(ObjectMapper objectMapper) {
    this.objectMapper = objectMapper;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    if (requiresPasswordChange() && !ALLOWED.contains(request.getMethod() + " " + path(request))) {
      response.setStatus(HttpStatus.FORBIDDEN.value());
      response.setContentType(MediaType.APPLICATION_JSON_VALUE);
      response.setCharacterEncoding(StandardCharsets.UTF_8.name());
      objectMapper.writeValue(
          response.getWriter(),
          ApiError.of("PASSWORD_CHANGE_REQUIRED", "초기 비밀번호를 먼저 변경해 주세요."));
      return;
    }
    filterChain.doFilter(request, response);
  }

  private boolean requiresPasswordChange() {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    return authentication != null
        && authentication.getPrincipal() instanceof AuthenticatedMember member
        && member.passwordChangeRequired();
  }

  private String path(HttpServletRequest request) {
    String uri = request.getRequestURI();
    String contextPath = request.getContextPath();
    return contextPath == null || contextPath.isEmpty() ? uri : uri.substring(contextPath.length());
  }
}
