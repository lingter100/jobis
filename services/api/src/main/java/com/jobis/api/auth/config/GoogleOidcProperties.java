package com.jobis.api.auth.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("jobis.auth.google")
public record GoogleOidcProperties(String clientId, String jwkSetUri) {

  private static final String DEFAULT_JWK_SET_URI =
      "https://www.googleapis.com/oauth2/v3/certs";

  public GoogleOidcProperties {
    if (clientId == null) {
      clientId = "";
    }
    if (jwkSetUri == null || jwkSetUri.isBlank()) {
      jwkSetUri = DEFAULT_JWK_SET_URI;
    }
  }

  public boolean enabled() {
    return !clientId.isBlank();
  }
}
