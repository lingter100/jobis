package com.jobis.api.auth.google;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class GoogleJwtIdTokenVerifierTest {

  private static final String CLIENT_ID = "jobis.apps.googleusercontent.com";

  @Test
  void acceptsOnlyGoogleIssuerExpectedAudienceAndVerifiedEmail() {
    Jwt valid = googleJwt("https://accounts.google.com", List.of(CLIENT_ID), true);

    assertThat(GoogleJwtIdTokenVerifier.hasValidGoogleClaims(valid, CLIENT_ID)).isTrue();
    assertThat(
            GoogleJwtIdTokenVerifier.hasValidGoogleClaims(
                googleJwt("https://malicious.example", List.of(CLIENT_ID), true), CLIENT_ID))
        .isFalse();
    assertThat(
            GoogleJwtIdTokenVerifier.hasValidGoogleClaims(
                googleJwt("https://accounts.google.com", List.of("other-client"), true),
                CLIENT_ID))
        .isFalse();
    assertThat(
            GoogleJwtIdTokenVerifier.hasValidGoogleClaims(
                googleJwt("https://accounts.google.com", List.of(CLIENT_ID), false), CLIENT_ID))
        .isFalse();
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
