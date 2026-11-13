package com.jobis.api.auth.config;

import java.util.HashSet;
import java.util.Set;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("jobis.auth.google")
public record GoogleOidcProperties(String clientId, String desktopClientId, String jwkSetUri) {

  private static final String DEFAULT_JWK_SET_URI =
      "https://www.googleapis.com/oauth2/v3/certs";

  public GoogleOidcProperties {
    if (clientId == null) {
      clientId = "";
    }
    if (desktopClientId == null) {
      desktopClientId = "";
    }
    if (jwkSetUri == null || jwkSetUri.isBlank()) {
      jwkSetUri = DEFAULT_JWK_SET_URI;
    }
  }

  public boolean enabled() {
    return !allowedClientIds().isEmpty();
  }

  public Set<String> allowedClientIds() {
    Set<String> clientIds = new HashSet<>();
    if (!clientId.isBlank()) {
      clientIds.add(clientId);
    }
    if (!desktopClientId.isBlank()) {
      clientIds.add(desktopClientId);
    }
    return Set.copyOf(clientIds);
  }
}
