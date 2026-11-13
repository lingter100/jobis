package com.jobis.api.auth.google;

import com.jobis.api.auth.config.GoogleOidcProperties;
import com.jobis.api.auth.exception.AuthException;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Component;

@Component
public class GoogleJwtIdTokenVerifier implements GoogleIdTokenVerifier {

  private static final Set<String> ALLOWED_ISSUERS =
      Set.of("accounts.google.com", "https://accounts.google.com");

  private final GoogleOidcProperties properties;
  private final JwtDecoder jwtDecoder;

  public GoogleJwtIdTokenVerifier(GoogleOidcProperties properties) {
    this.properties = properties;
    NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri(properties.jwkSetUri()).build();
    OAuth2TokenValidator<Jwt> googleClaims = this::validateGoogleClaims;
    decoder.setJwtValidator(
        new DelegatingOAuth2TokenValidator<>(JwtValidators.createDefault(), googleClaims));
    this.jwtDecoder = decoder;
  }

  @Override
  public GoogleIdentity verify(String credential) {
    if (!properties.enabled()) {
      throw new AuthException(
          HttpStatus.SERVICE_UNAVAILABLE,
          "GOOGLE_LOGIN_NOT_CONFIGURED",
          "Google 로그인이 아직 설정되지 않았습니다.");
    }

    try {
      Jwt jwt = jwtDecoder.decode(credential);
      return new GoogleIdentity(
          jwt.getSubject(), jwt.getClaimAsString("email"), jwt.getClaimAsString("name"));
    } catch (JwtException | IllegalArgumentException exception) {
      throw new AuthException(
          HttpStatus.UNAUTHORIZED,
          "INVALID_GOOGLE_ID_TOKEN",
          "Google 인증 정보를 확인하지 못했습니다.");
    }
  }

  private OAuth2TokenValidatorResult validateGoogleClaims(Jwt jwt) {
    if (hasValidGoogleClaims(jwt, properties.allowedClientIds())) {
      return OAuth2TokenValidatorResult.success();
    }
    return OAuth2TokenValidatorResult.failure(
        new OAuth2Error("invalid_google_id_token", "Google ID token claims are invalid", null));
  }

  static boolean hasValidGoogleClaims(Jwt jwt, Set<String> clientIds) {
    boolean validIssuer =
        jwt.getIssuer() != null && ALLOWED_ISSUERS.contains(jwt.getIssuer().toString());
    boolean validAudience = jwt.getAudience().stream().anyMatch(clientIds::contains);
    boolean validSubject = jwt.getSubject() != null && !jwt.getSubject().isBlank();
    boolean validEmail =
        jwt.getClaimAsString("email") != null && !jwt.getClaimAsString("email").isBlank();
    boolean verifiedEmail = Boolean.TRUE.equals(jwt.getClaim("email_verified"));
    return validIssuer && validAudience && validSubject && validEmail && verifiedEmail;
  }
}
