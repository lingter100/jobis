package com.jobis.api.common.privacy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * 문의·자소서·경험 본문과 문의 첨부를 암호문 컬럼으로 옮기는 V57 변환 (ADR-0161). 통합 테스트는 Flyway를 끄고 스키마를 따로 만들기
 * 때문에, V56을 적용한 직후와 같은 모양(평문 컬럼과 암호문 컬럼이 함께 있는 표)을 직접 만들어 확인한다.
 */
class PersonalContentBackfillTest {

  private static final String ENCRYPTION_KEY = "am9iaXMtdGVzdC1vbmx5LWVuY3J5cHRpb24ta2V5LTE=";
  private static final String HASH_KEY = "am9iaXMtdGVzdC1vbmx5LWhhc2gta2V5LTAwMDAwMDE=";
  private static final String LETTER_ID = "0b6f3a0e-6d0e-4a55-9a43-0d3c1c0a7b11";
  private static final String DELETED_LETTER_ID = "9d2b7c44-1f0a-4f6e-8a0b-5e6f7a8b9c00";
  private static final String EXPERIENCE_ID = "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
  private static final String BARE_EXPERIENCE_ID = "7e8f9a0b-1c2d-4e3f-a4b5-c6d7e8f9a0b1";

  private final PersonalDataCipher cipher =
      new PersonalDataCipher(ENCRYPTION_KEY, HASH_KEY, null, null);
  private Connection connection;

  @BeforeEach
  void createLegacyTables() throws SQLException {
    connection =
        DriverManager.getConnection(
            "jdbc:h2:mem:pii-content-" + UUID.randomUUID() + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE");
    execute(
        "CREATE TABLE inquiry (id BIGINT PRIMARY KEY, content TEXT NOT NULL,"
            + " content_enc MEDIUMTEXT)");
    execute(
        "CREATE TABLE inquiry_message (id BIGINT PRIMARY KEY, body TEXT NOT NULL,"
            + " body_enc MEDIUMTEXT)");
    execute(
        "CREATE TABLE inquiry_attachment (id BIGINT PRIMARY KEY, content MEDIUMBLOB NOT NULL,"
            + " content_enc MEDIUMTEXT)");
    execute(
        "CREATE TABLE cover_letter (id CHAR(36) PRIMARY KEY, items_json MEDIUMTEXT NOT NULL,"
            + " items_enc MEDIUMTEXT)");
    execute(
        "CREATE TABLE experience (id CHAR(36) PRIMARY KEY, content MEDIUMTEXT NOT NULL,"
            + " role TEXT, action TEXT, result TEXT, content_enc MEDIUMTEXT,"
            + " role_enc MEDIUMTEXT, action_enc MEDIUMTEXT, result_enc MEDIUMTEXT)");
  }

  @AfterEach
  void closeConnection() throws SQLException {
    connection.close();
  }

  @Test
  void movesEveryBodyAndFileIntoEncryptedColumnsWithoutChangingThem() throws SQLException {
    String question = "  지원서가 저장이 안 돼요.\r\n한글 😀 é\t끝  ";
    String items = "[{\"question\":\"지원 동기\",\"answer\":\"" + "가".repeat(20000) + "\"}]";
    byte[] image = new byte[70_000];
    for (int index = 0; index < image.length; index++) {
      image[index] = (byte) (index * 7 + index / 251);
    }
    insert("INSERT INTO inquiry (id, content) VALUES (1, ?)", question);
    insert("INSERT INTO inquiry (id, content) VALUES (2, ?)", "두 번째 문의");
    insert("INSERT INTO inquiry_message (id, body) VALUES (10, ?)", "확인해 볼게요.");
    insert("INSERT INTO inquiry_attachment (id, content) VALUES (20, ?)", image);
    insert("INSERT INTO inquiry_attachment (id, content) VALUES (21, ?)", new byte[] {(byte) 0xff});
    insert("INSERT INTO cover_letter (id, items_json) VALUES ('" + LETTER_ID + "', ?)", items);
    insert("INSERT INTO cover_letter (id, items_json) VALUES ('" + DELETED_LETTER_ID + "', ?)", "[]");
    execute(
        "INSERT INTO experience (id, content, role, action, result) VALUES ('"
            + EXPERIENCE_ID
            + "', '배포 자동화', '백엔드', '파이프라인 구성', '배포 시간 단축')");
    execute(
        "INSERT INTO experience (id, content) VALUES ('" + BARE_EXPERIENCE_ID + "', '내용만 있음')");

    PersonalContentBackfill.Result result = new PersonalContentBackfill(cipher).run(connection);

    assertThat(result).isEqualTo(new PersonalContentBackfill.Result(2, 1, 2, 2, 2));

    String storedQuestion = value("SELECT content_enc FROM inquiry WHERE id = 1");
    assertThat(storedQuestion).startsWith(cipher.currentCipherPrefix()).doesNotContain("지원서");
    assertThat(cipher.decrypt(storedQuestion)).isEqualTo(question);
    assertThat(cipher.decrypt(value("SELECT content_enc FROM inquiry WHERE id = 2")))
        .isEqualTo("두 번째 문의");
    assertThat(cipher.decrypt(value("SELECT body_enc FROM inquiry_message WHERE id = 10")))
        .isEqualTo("확인해 볼게요.");

    String storedImage = value("SELECT content_enc FROM inquiry_attachment WHERE id = 20");
    assertThat(storedImage).startsWith(cipher.currentCipherPrefix());
    assertThat(cipher.decryptBytes(storedImage)).isEqualTo(image);
    assertThat(
            cipher.decryptBytes(value("SELECT content_enc FROM inquiry_attachment WHERE id = 21")))
        .isEqualTo(new byte[] {(byte) 0xff});

    String storedItems = value("SELECT items_enc FROM cover_letter WHERE id = '" + LETTER_ID + "'");
    assertThat(storedItems).startsWith(cipher.currentCipherPrefix()).doesNotContain("지원 동기");
    assertThat(cipher.decrypt(storedItems)).isEqualTo(items);
    // 삭제해 비워 둔 자소서('[]')도 암호문으로 옮긴다. V58이 빈 암호문 컬럼을 허용하지 않기 때문이다.
    assertThat(
            cipher.decrypt(
                value("SELECT items_enc FROM cover_letter WHERE id = '" + DELETED_LETTER_ID + "'")))
        .isEqualTo("[]");

    String experience = " FROM experience WHERE id = '" + EXPERIENCE_ID + "'";
    assertThat(cipher.decrypt(value("SELECT content_enc" + experience))).isEqualTo("배포 자동화");
    assertThat(cipher.decrypt(value("SELECT role_enc" + experience))).isEqualTo("백엔드");
    assertThat(cipher.decrypt(value("SELECT action_enc" + experience))).isEqualTo("파이프라인 구성");
    assertThat(cipher.decrypt(value("SELECT result_enc" + experience))).isEqualTo("배포 시간 단축");
    // 비어 있던 선택 항목은 그대로 비어 있다.
    String bare = " FROM experience WHERE id = '" + BARE_EXPERIENCE_ID + "'";
    assertThat(cipher.decrypt(value("SELECT content_enc" + bare))).isEqualTo("내용만 있음");
    assertThat(value("SELECT role_enc" + bare)).isNull();
    assertThat(value("SELECT action_enc" + bare)).isNull();
    assertThat(value("SELECT result_enc" + bare)).isNull();
  }

  @Test
  void emptyTablesConvertNothing() throws SQLException {
    assertThat(new PersonalContentBackfill(cipher).run(connection))
        .isEqualTo(new PersonalContentBackfill.Result(0, 0, 0, 0, 0));
  }

  @Test
  void migrationKeepsTheVersionFlywayReadsFromItsClassName() {
    V57__Encrypt_personal_content migration = new V57__Encrypt_personal_content(cipher);

    assertThat(migration.getVersion().getVersion()).isEqualTo("57");
    assertThat(migration.getDescription()).containsIgnoringCase("personal content");
  }

  @Test
  void stopsWhenAStoredValueCannotBeReadBack() throws SQLException {
    // 암호문 컬럼이 너무 짧아 값이 잘리면 다시 풀 수 없다. 이런 경우 변환을 끝내지 않고 멈춰야 한다.
    execute("DROP TABLE inquiry_message");
    execute(
        "CREATE TABLE inquiry_message (id BIGINT PRIMARY KEY, body TEXT NOT NULL,"
            + " body_enc VARCHAR(20))");
    insert("INSERT INTO inquiry_message (id, body) VALUES (11, ?)", "잘릴 글");

    assertThatThrownBy(() -> new PersonalContentBackfill(cipher).run(connection))
        .isInstanceOfAny(IllegalStateException.class, SQLException.class);
  }

  private void execute(String sql) throws SQLException {
    try (Statement statement = connection.createStatement()) {
      statement.execute(sql);
    }
  }

  private void insert(String sql, Object value) throws SQLException {
    try (PreparedStatement statement = connection.prepareStatement(sql)) {
      statement.setObject(1, value);
      statement.executeUpdate();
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
