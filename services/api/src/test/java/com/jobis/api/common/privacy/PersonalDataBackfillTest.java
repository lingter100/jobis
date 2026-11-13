package com.jobis.api.common.privacy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * 기존 평문을 암호문 컬럼으로 옮기는 V54 변환 (ADR-0163). 통합 테스트는 Flyway를 끄고 엔티티로 스키마를 만들기 때문에, V53을 적용한 직후와
 * 같은 모양(평문 컬럼과 암호문 컬럼이 함께 있는 표)을 직접 만들어 확인한다.
 */
class PersonalDataBackfillTest {

  private static final String ENCRYPTION_KEY = "am9iaXMtdGVzdC1vbmx5LWVuY3J5cHRpb24ta2V5LTE=";
  private static final String HASH_KEY = "am9iaXMtdGVzdC1vbmx5LWhhc2gta2V5LTAwMDAwMDE=";

  private final PersonalDataCipher cipher =
      new PersonalDataCipher(ENCRYPTION_KEY, HASH_KEY, null, null);
  private Connection connection;

  @BeforeEach
  void createLegacyTables() throws SQLException {
    connection =
        DriverManager.getConnection(
            "jdbc:h2:mem:pii-backfill-" + UUID.randomUUID() + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE");
    execute(
        "CREATE TABLE app_member (id BIGINT PRIMARY KEY, real_name VARCHAR(50),"
            + " phone_number VARCHAR(20), real_name_enc VARCHAR(400),"
            + " phone_number_enc VARCHAR(160), phone_number_hash VARCHAR(73))");
    execute(
        "CREATE TABLE admin_profile (member_id BIGINT PRIMARY KEY, real_name VARCHAR(50),"
            + " work_phone VARCHAR(30), real_name_enc VARCHAR(400), work_phone_enc VARCHAR(160))");
    execute(
        "CREATE TABLE inquiry (id BIGINT PRIMARY KEY, reply_email VARCHAR(255),"
            + " reply_email_enc VARCHAR(1500))");
    execute(
        "CREATE TABLE application_profile (member_id BIGINT PRIMARY KEY, rows_json CLOB NOT NULL,"
            + " rows_enc CLOB)");
  }

  @AfterEach
  void closeConnection() throws SQLException {
    connection.close();
  }

  @Test
  void movesEveryPlainValueIntoEncryptedColumnsAndBuildsPhoneHash() throws SQLException {
    execute("INSERT INTO app_member VALUES (1, '홍길동', '01012345678', NULL, NULL, NULL)");
    execute("INSERT INTO app_member VALUES (2, '김하나', '01012345678', NULL, NULL, NULL)");
    execute("INSERT INTO app_member VALUES (3, NULL, NULL, NULL, NULL, NULL)");
    execute("INSERT INTO admin_profile VALUES (9, '김운영', NULL, NULL, NULL)");
    execute("INSERT INTO admin_profile VALUES (10, NULL, '02-123-4567', NULL, NULL)");
    execute("INSERT INTO inquiry VALUES (5, 'owner@example.com', NULL)");
    execute("INSERT INTO inquiry VALUES (6, NULL, NULL)");
    String profile =
        "[{\"kind\":\"PERSONAL\",\"values\":{\"address\":\"" + "가".repeat(5000) + "\"}}]";
    try (var insert =
        connection.prepareStatement(
            "INSERT INTO application_profile (member_id, rows_json) VALUES (1, ?)")) {
      insert.setString(1, profile);
      insert.executeUpdate();
    }

    PersonalDataBackfill.Result result = new PersonalDataBackfill(cipher).run(connection);

    assertThat(result).isEqualTo(new PersonalDataBackfill.Result(2, 2, 1, 1));

    String firstName = value("SELECT real_name_enc FROM app_member WHERE id = 1");
    String firstPhone = value("SELECT phone_number_enc FROM app_member WHERE id = 1");
    assertThat(firstName).startsWith("v1:").doesNotContain("홍길동");
    assertThat(cipher.decrypt(firstName)).isEqualTo("홍길동");
    assertThat(firstPhone).startsWith("v1:").doesNotContain("01012345678");
    assertThat(cipher.decrypt(firstPhone)).isEqualTo("01012345678");
    // 같은 번호는 암호문이 달라도 검색용 해시가 같아 아이디 찾기가 둘 다 찾는다.
    assertThat(value("SELECT phone_number_enc FROM app_member WHERE id = 2"))
        .isNotEqualTo(firstPhone);
    assertThat(value("SELECT phone_number_hash FROM app_member WHERE id = 1"))
        .isEqualTo(cipher.phoneHash("01012345678"))
        .isEqualTo(value("SELECT phone_number_hash FROM app_member WHERE id = 2"));
    // 값이 없던 행은 그대로 비어 있다.
    assertThat(value("SELECT real_name_enc FROM app_member WHERE id = 3")).isNull();
    assertThat(value("SELECT phone_number_hash FROM app_member WHERE id = 3")).isNull();

    assertThat(cipher.decrypt(value("SELECT real_name_enc FROM admin_profile WHERE member_id = 9")))
        .isEqualTo("김운영");
    assertThat(value("SELECT work_phone_enc FROM admin_profile WHERE member_id = 9")).isNull();
    assertThat(value("SELECT real_name_enc FROM admin_profile WHERE member_id = 10")).isNull();
    assertThat(
            cipher.decrypt(value("SELECT work_phone_enc FROM admin_profile WHERE member_id = 10")))
        .isEqualTo("02-123-4567");

    assertThat(cipher.decrypt(value("SELECT reply_email_enc FROM inquiry WHERE id = 5")))
        .isEqualTo("owner@example.com");
    assertThat(value("SELECT reply_email_enc FROM inquiry WHERE id = 6")).isNull();

    String storedProfile = value("SELECT rows_enc FROM application_profile WHERE member_id = 1");
    assertThat(storedProfile).startsWith("v1:").doesNotContain("PERSONAL");
    assertThat(cipher.decrypt(storedProfile)).isEqualTo(profile);
  }

  @Test
  void emptyTablesConvertNothing() throws SQLException {
    assertThat(new PersonalDataBackfill(cipher).run(connection))
        .isEqualTo(new PersonalDataBackfill.Result(0, 0, 0, 0));
  }

  @Test
  void migrationKeepsTheVersionFlywayReadsFromItsClassName() {
    V54__Encrypt_personal_data migration = new V54__Encrypt_personal_data(cipher);

    assertThat(migration.getVersion().getVersion()).isEqualTo("54");
    assertThat(migration.getDescription()).containsIgnoringCase("personal data");
  }

  @Test
  void stopsWhenAStoredValueCannotBeReadBack() throws SQLException {
    // 암호문 컬럼이 너무 짧아 값이 잘리면 다시 풀 수 없다. 이런 경우 변환을 끝내지 않고 멈춰야 한다.
    execute("DROP TABLE inquiry");
    execute(
        "CREATE TABLE inquiry (id BIGINT PRIMARY KEY, reply_email VARCHAR(255),"
            + " reply_email_enc VARCHAR(20))");
    execute("INSERT INTO inquiry VALUES (7, 'owner@example.com', NULL)");

    assertThatThrownBy(() -> new PersonalDataBackfill(cipher).run(connection))
        .isInstanceOfAny(IllegalStateException.class, SQLException.class);
  }

  private void execute(String sql) throws SQLException {
    try (Statement statement = connection.createStatement()) {
      statement.execute(sql);
    }
  }

  private String value(String sql) throws SQLException {
    try (Statement statement = connection.createStatement();
        ResultSet rows = statement.executeQuery(sql)) {
      assertThat(rows.next()).isTrue();
      return rows.getString(1);
    }
  }
}
