package com.jobis.api.common.privacy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.MapPropertySource;

/** 키 설정에 따른 시작 동작 (ADR-0163). 키가 없으면 평문 저장으로 넘어가지 않고 시작에 실패해야 한다. */
class PersonalDataConfigurationTest {

  private static final String ENCRYPTION_KEY = "am9iaXMtdGVzdC1vbmx5LWVuY3J5cHRpb24ta2V5LTE=";
  private static final String HASH_KEY = "am9iaXMtdGVzdC1vbmx5LWhhc2gta2V5LTAwMDAwMDE=";

  @Test
  void startsWhenBothKeysAreConfigured() {
    try (AnnotationConfigApplicationContext context =
        context(
            Map.of(
                "jobis.personal-data.encryption-key", ENCRYPTION_KEY,
                "jobis.personal-data.hash-key", HASH_KEY,
                "jobis.personal-data.previous-encryption-key", "",
                "jobis.personal-data.previous-hash-key", ""))) {
      context.refresh();

      PersonalDataCipher cipher = context.getBean(PersonalDataCipher.class);
      assertThat(cipher.decrypt(cipher.encrypt("홍길동"))).isEqualTo("홍길동");
      assertThat(cipher.hasPreviousKeys()).isFalse();
      assertThat(context.getBean(PersonalDataProperties.class).toString())
          .doesNotContain(ENCRYPTION_KEY)
          .doesNotContain(HASH_KEY);
    }
  }

  @Test
  void failsToStartWhenEncryptionKeyIsMissing() {
    assertStartupFails(
        Map.of("jobis.personal-data.encryption-key", "", "jobis.personal-data.hash-key", HASH_KEY),
        "PII_ENCRYPTION_KEY");
  }

  @Test
  void failsToStartWhenHashKeyIsMissing() {
    assertStartupFails(
        Map.of("jobis.personal-data.encryption-key", ENCRYPTION_KEY), "PII_HASH_KEY");
  }

  @Test
  void failsToStartWhenKeyIsMalformedOrReused() {
    assertStartupFails(
        Map.of(
            "jobis.personal-data.encryption-key", "c2hvcnQ=",
            "jobis.personal-data.hash-key", HASH_KEY),
        "32바이트");
    assertStartupFails(
        Map.of(
            "jobis.personal-data.encryption-key", ENCRYPTION_KEY,
            "jobis.personal-data.hash-key", ENCRYPTION_KEY),
        "서로 다른");
  }

  private static void assertStartupFails(Map<String, Object> properties, String messagePart) {
    try (AnnotationConfigApplicationContext context = context(properties)) {
      assertThatThrownBy(context::refresh)
          .hasRootCauseInstanceOf(PersonalDataKeyException.class)
          .rootCause()
          .hasMessageContaining(messagePart);
    }
  }

  private static AnnotationConfigApplicationContext context(Map<String, Object> properties) {
    AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext();
    context
        .getEnvironment()
        .getPropertySources()
        .addFirst(new MapPropertySource("personal-data-test", properties));
    context.register(TestApplication.class);
    return context;
  }

  @Configuration(proxyBeanMethods = false)
  @EnableConfigurationProperties(PersonalDataProperties.class)
  @Import(PersonalDataConfiguration.class)
  static class TestApplication {}
}
