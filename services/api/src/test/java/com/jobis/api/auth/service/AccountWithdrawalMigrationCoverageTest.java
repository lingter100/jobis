package com.jobis.api.auth.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

class AccountWithdrawalMigrationCoverageTest {

  private static final Pattern TABLE =
      Pattern.compile(
          "CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?`?([a-zA-Z0-9_]+)`?"
              + "\\s*\\((.*?)\\)\\s*(?:ENGINE\\s*=|;)",
          Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
  private static final Pattern MEMBER_FOREIGN_KEY =
      Pattern.compile(
          "FOREIGN\\s+KEY\\s*\\(([^)]+)\\)\\s*REFERENCES\\s+`?app_member`?\\s*\\(",
          Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

  @Test
  void everyMemberForeignKeyHasAnExplicitWithdrawalHandlingPolicy() throws IOException {
    Set<AccountWithdrawalDataPolicy.MemberReference> actual = new LinkedHashSet<>();
    Path migrations = Path.of("src/main/resources/db/migration");

    try (var files = Files.list(migrations)) {
      for (Path file : files.filter(path -> path.toString().endsWith(".sql")).sorted().toList()) {
        var tables = TABLE.matcher(Files.readString(file));
        while (tables.find()) {
          String table = tables.group(1);
          var foreignKeys = MEMBER_FOREIGN_KEY.matcher(tables.group(2));
          while (foreignKeys.find()) {
            for (String column : foreignKeys.group(1).split(",")) {
              actual.add(
                  new AccountWithdrawalDataPolicy.MemberReference(
                      table, column.replace("`", "").trim()));
            }
          }
        }
      }
    }

    assertThat(actual).containsExactlyInAnyOrderElementsOf(AccountWithdrawalDataPolicy.references());
    assertThat(actual)
        .allSatisfy(
            reference -> assertThat(AccountWithdrawalDataPolicy.handling(reference)).isNotNull());
    assertThat(AccountWithdrawalDataPolicy.deletionReferences())
        .allSatisfy(
            reference ->
                assertThat(AccountWithdrawalDataPolicy.handling(reference))
                    .isEqualTo(AccountWithdrawalDataPolicy.Handling.DELETE_WITH_ACCOUNT));
  }
}
