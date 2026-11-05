package com.jobis.api.common.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class EmailMaskingTest {

  @Test
  void keepsFirstTwoLettersOfLocalPartAndWholeDomain() {
    assertThat(EmailMasking.mask("user1@example.com")).isEqualTo("us**@example.com");
    assertThat(EmailMasking.mask("abc@jobis.co.kr")).isEqualTo("ab**@jobis.co.kr");
  }

  @Test
  void keepsOnlyFirstLetterWhenLocalPartIsShort() {
    assertThat(EmailMasking.mask("ab@example.com")).isEqualTo("a**@example.com");
    assertThat(EmailMasking.mask("a@example.com")).isEqualTo("a**@example.com");
  }

  @Test
  void handlesMissingOrMalformedValues() {
    assertThat(EmailMasking.mask(null)).isNull();
    assertThat(EmailMasking.mask("")).isEmpty();
    assertThat(EmailMasking.mask("not-an-email")).isEqualTo("n**");
  }
}
