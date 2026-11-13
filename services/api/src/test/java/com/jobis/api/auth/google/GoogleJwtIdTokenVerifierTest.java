package com.jobis.api.auth.google;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobis.api.auth.config.GoogleOidcProperties;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class GoogleJwtIdTokenVerifierTest {

  private static final String CLIENT_ID = "jobis.apps.googleusercontent.com";
  private static final String DESKTOP_CLIENT_ID = "jobis-desktop.apps.googleusercontent.com";

  @Test
  void acceptsOnlyGoogleIssuerExpectedAudienceAndVerifiedEmail() {
    Jwt valid = googleJwt("https://accounts.google.com", List.of(CLIENT_ID), true);

    Set<String> clientIds = Set.of(CLIENT_ID, DESKTOP_CLIENT_ID);

    assertThat(GoogleJwtIdTokenVerifier.hasValidGoogleClaims(valid, clientIds)).isTrue();
    assertThat(
            GoogleJwtIdTokenVerifier.hasValidGoogleClaims(
                googleJwt("https://accounts.google.com", List.of(DESKTOP_CLIENT_ID), true),
                clientIds))
        .isTrue();
    assertThat(
            GoogleJwtIdTokenVerifier.hasValidGoogleClaims(
                googleJwt("https://malicious.example", List.of(CLIENT_ID), true), clientIds))
        .isFalse();
    assertThat(
            GoogleJwtIdTokenVerifier.hasValidGoogleClaims(
                googleJwt("https://accounts.google.com", List.of("other-client"), true),
                clientIds))
        .isFalse();
    assertThat(
            GoogleJwtIdTokenVerifier.hasValidGoogleClaims(
                googleJwt("https://accounts.google.com", List.of(CLIENT_ID), false), clientIds))
        .isFalse();
  }

  @Test
  void enablesGoogleLoginWithEitherWebOrDesktopClientId() {
    GoogleOidcProperties desktopOnly =
        new GoogleOidcProperties("", DESKTOP_CLIENT_ID, null);

    assertThat(desktopOnly.enabled()).isTrue();
    assertThat(desktopOnly.allowedClientIds()).containsExactly(DESKTOP_CLIENT_ID);
    assertThat(new GoogleOidcProperties("", "", null).enabled()).isFalse();
  }

  private Jwt googleJwt(String issuer, List<String> audience, boolean emailVerified) {
    Instant now = Instant.now();
    return Jwt.withTokenValue("test-token")
        .header("alg", "RS256")
        .issuer(issuer)
        .audience(audience)
        .subject("google-subject")
        .issuedAt(now.minusSeconds(30))
        .expiresAt(now.plusSeconds(300))
        .claim("email", "user@example.com")
        .claim("email_verified", emailVerified)
        .build();
  }
}
