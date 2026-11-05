package com.jobis.api.auth.security;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.service.AuthService;
import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class SessionAuthenticationFilter extends OncePerRequestFilter {

  private final AuthService authService;
  private final AuthProperties properties;

  public SessionAuthenticationFilter(AuthService authService, AuthProperties properties) {
    this.authService = authService;
    this.properties = properties;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    if (SecurityContextHolder.getContext().getAuthentication() == null) {
      findCookie(request, properties.sessionCookieName())
          .flatMap(cookie -> authService.authenticate(cookie.getValue()))
          .ifPresent(this::authenticate);
    }
    filterChain.doFilter(request, response);
  }

  private Optional<Cookie> findCookie(HttpServletRequest request, String name) {
    if (request.getCookies() == null) {
      return Optional.empty();
    }
    return Arrays.stream(request.getCookies())
        .filter(cookie -> name.equals(cookie.getName()))
        .findFirst();
  }

  /** 최고 관리자는 관리자 계정 API용 ROLE_SUPER_ADMIN을 함께 받는다 (ADR-0090). */
  private void authenticate(AuthenticatedMember member) {
    List<SimpleGrantedAuthority> authorities =
        member.isSuperAdmin()
            ? List.of(
                new SimpleGrantedAuthority("ROLE_" + member.role()),
                new SimpleGrantedAuthority("ROLE_SUPER_ADMIN"))
            : List.of(new SimpleGrantedAuthority("ROLE_" + member.role()));
    UsernamePasswordAuthenticationToken authentication =
        UsernamePasswordAuthenticationToken.authenticated(member, null, authorities);
    SecurityContextHolder.getContext().setAuthentication(authentication);
  }
}
