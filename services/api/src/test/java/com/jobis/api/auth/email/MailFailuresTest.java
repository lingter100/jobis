package com.jobis.api.auth.email;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.ConnectException;
import org.junit.jupiter.api.Test;

class MailFailuresTest {

  @Test
  void describesTheFailureAndItsCausesInOrder() {
    Exception failure =
        new IllegalStateException(
            "Mail server connection failed", new ConnectException("Connection timed out"));

    assertThat(MailFailures.describe(failure))
        .isEqualTo(
            "IllegalStateException: Mail server connection failed"
                + " <- ConnectException: Connection timed out");
  }

  @Test
  void hidesEmailAddressesAndLineBreaks() {
    Exception failure =
        new IllegalStateException(
            "550 5.1.1 <someone@example.com>:\n Recipient address rejected");

    assertThat(MailFailures.describe(failure))
        .isEqualTo("IllegalStateException: 550 5.1.1 <<이메일>>: Recipient address rejected")
        .doesNotContain("someone@example.com");
  }

  @Test
  void shortensVeryLongMessagesAndSkipsEmptyOnes() {
    assertThat(MailFailures.describe(new IllegalStateException("가".repeat(400))))
        .isEqualTo("IllegalStateException: " + "가".repeat(300) + "…");
    assertThat(MailFailures.describe(new IllegalStateException()))
        .isEqualTo("IllegalStateException");
  }
}
