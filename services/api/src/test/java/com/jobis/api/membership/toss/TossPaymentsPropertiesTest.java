package com.jobis.api.membership.toss;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

/** 결제위젯 테스트 키만 받는지 확인한다. 키는 합성 값이다. */
class TossPaymentsPropertiesTest {

  @Test
  void emptyKeysDisablePaymentOnly() {
    var properties = new TossPaymentsProperties(null, " ", null, null, null, null);

    assertThat(properties.configured()).isFalse();
    assertThat(properties.baseUrl()).hasToString("https://api.tosspayments.com");
  }

  @Test
  void acceptsWidgetTestKeyPairAndHidesSecretInToString() {
    var properties =
        new TossPaymentsProperties(
            "test_gsk_synthetic_secret", "test_gck_synthetic_client", null, null, null, null);

    assertThat(properties.configured()).isTrue();
    assertThat(properties.toString()).doesNotContain("synthetic");
  }

  @Test
  void rejectsLiveKeysApiIndividualKeysAndHalfConfiguredPairs() {
    String[][] invalid = {
      {"live_gsk_synthetic", "live_gck_synthetic"},
      {"test_sk_synthetic", "test_ck_synthetic"},
      {"test_gsk_synthetic", "test_ck_synthetic"},
      {"test_gsk_synthetic", ""},
      {"", "test_gck_synthetic"}
    };
    for (String[] keys : invalid) {
      assertThatThrownBy(() -> new TossPaymentsProperties(keys[0], keys[1], null, null, null, null))
          .isInstanceOf(IllegalArgumentException.class)
          .message()
          .doesNotContain("synthetic");
    }
  }
}
