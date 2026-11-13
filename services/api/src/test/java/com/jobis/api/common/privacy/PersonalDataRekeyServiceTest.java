package com.jobis.api.common.privacy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** 키 교체: 옛 키로 잠근 값을 새 키로 다시 잠그고 검색용 해시를 다시 만든다 (ADR-0163). */
class PersonalDataRekeyServiceTest {

  private static final String OLD_KEY = key("jobis-test-only-encryption-key-1");
  private static final String OLD_HASH = key("jobis-test-only-hash-key-0000001");
  private static final String NEW_KEY = key("jobis-test-only-encryption-key-2");
  private static final String NEW_HASH = key("jobis-test-only-hash-key-0000002");

  private final PersonalDataCipher oldCipher =
      new PersonalDataCipher(OLD_KEY, OLD_HASH, null, null);
  private final PersonalDataCipher rotating =
      new PersonalDataCipher(NEW_KEY, NEW_HASH, OLD_KEY, OLD_HASH);
  private final PersonalDataCipher newOnly = new PersonalDataCipher(NEW_KEY, NEW_HASH, null, null);
  private JdbcTemplate jdbc;

  @BeforeEach
  void createTables() {
    jdbc =
        new JdbcTemplate(
            new DriverManagerDataSource(
                "jdbc:h2:mem:pii-rekey-"
                    + UUID.randomUUID()
                    + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1"));
    jdbc.execute(
        "CREATE TABLE app_member (id BIGINT PRIMARY KEY, real_name_enc VARCHAR(400),"
            + " phone_number_enc VARCHAR(160), phone_number_hash VARCHAR(73))");
    jdbc.execute(
        "CREATE TABLE admin_profile (member_id BIGINT PRIMARY KEY, real_name_enc VARCHAR(400),"
            + " work_phone_enc VARCHAR(160))");
    jdbc.execute("CREATE TABLE inquiry (id BIGINT PRIMARY KEY, reply_email_enc VARCHAR(1500))");
    jdbc.execute(
        "CREATE TABLE application_profile (member_id BIGINT PRIMARY KEY, rows_enc TEXT NOT NULL)");
  }

  @Test
  void rekeyMovesOldValuesToTheCurrentKeysAndCanRunAgain() {
    insertOldRows();
    // 이미 새 키로 저장된 행과 값이 없는 행은 건드리지 않는다.
    String alreadyNew = rotating.encrypt("이미새키");
    jdbc.update("INSERT INTO app_member VALUES (2, ?, NULL, NULL)", alreadyNew);
    jdbc.update("INSERT INTO app_member VALUES (3, NULL, NULL, NULL)");

    PersonalDataRekeyService service = new PersonalDataRekeyService(jdbc, rotating);
    assertThatCode(service::verifyReadable).doesNotThrowAnyException();

    assertThat(service.rekey()).isEqualTo(new PersonalDataRekeyService.Result(6, 1));

    String prefix = newOnly.currentCipherPrefix();
    assertThat(stored("SELECT real_name_enc FROM app_member WHERE id = 1")).startsWith(prefix);
    assertThat(newOnly.decrypt(stored("SELECT real_name_enc FROM app_member WHERE id = 1")))
        .isEqualTo("홍길동");
    assertThat(newOnly.decrypt(stored("SELECT phone_number_enc FROM app_member WHERE id = 1")))
        .isEqualTo("01012345678");
    assertThat(stored("SELECT phone_number_hash FROM app_member WHERE id = 1"))
        .isEqualTo(newOnly.phoneHash("01012345678"));
    assertThat(stored("SELECT real_name_enc FROM app_member WHERE id = 2")).isEqualTo(alreadyNew);
    assertThat(newOnly.decrypt(stored("SELECT real_name_enc FROM admin_profile")))
        .isEqualTo("김운영");
    assertThat(newOnly.decrypt(stored("SELECT work_phone_enc FROM admin_profile")))
        .isEqualTo("02-123-4567");
    assertThat(newOnly.decrypt(stored("SELECT reply_email_enc FROM inquiry")))
        .isEqualTo("owner@example.com");
    assertThat(newOnly.decrypt(stored("SELECT rows_enc FROM application_profile")))
        .isEqualTo(profile());

    // 다시 실행해도 바뀌는 것이 없고, 이제 이전 키 없이도 모두 읽을 수 있다.
    assertThat(service.rekey()).isEqualTo(new PersonalDataRekeyService.Result(0, 0));
    assertThatCode(new PersonalDataRekeyService(jdbc, newOnly)::verifyReadable)
        .doesNotThrowAnyException();
  }

  @Test
  void startupCheckFailsWhenOldValuesRemainButPreviousKeysAreMissing() {
    insertOldRows();

    assertThatThrownBy(new PersonalDataRekeyService(jdbc, newOnly)::verifyReadable)
        .isInstanceOf(PersonalDataKeyException.class)
        .hasMessageContaining("app_member.real_name_enc 1행")
        .hasMessageContaining("app_member.phone_number_hash 1행")
        .hasMessageContaining("application_profile.rows_enc 1행")
        .hasMessageContaining("PII_ENCRYPTION_KEY_PREVIOUS")
        .hasMessageNotContaining("홍길동")
        .hasMessageNotContaining("01012345678");
  }

  @Test
  void rekeyHandlesMoreRowsThanOneBatch() {
    for (int id = 1; id <= 450; id++) {
      jdbc.update(
          "INSERT INTO inquiry VALUES (?, ?)", id, oldCipher.encrypt("user" + id + "@example.com"));
    }

    PersonalDataRekeyService service = new PersonalDataRekeyService(jdbc, rotating);

    assertThat(service.rekey()).isEqualTo(new PersonalDataRekeyService.Result(450, 0));
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM inquiry WHERE reply_email_enc LIKE ?",
                Integer.class,
                newOnly.currentCipherPrefix() + "%"))
        .isEqualTo(450);
    assertThat(newOnly.decrypt(stored("SELECT reply_email_enc FROM inquiry WHERE id = 450")))
        .isEqualTo("user450@example.com");
  }

  /** 본문·첨부 (ADR-0165): 글자 ID(UUID)를 쓰는 표와 파일 내용도 묶음 크기를 넘겨 가며 모두 옮긴다. */
  @Test
  void rekeyHandlesTextKeysAndFileContent() {
    jdbc.execute("ALTER TABLE inquiry ADD COLUMN content_enc MEDIUMTEXT");
    jdbc.execute("CREATE TABLE inquiry_message (id BIGINT PRIMARY KEY, body_enc MEDIUMTEXT)");
    jdbc.execute(
        "CREATE TABLE inquiry_attachment (id BIGINT PRIMARY KEY, content_enc MEDIUMTEXT)");
    jdbc.execute("CREATE TABLE cover_letter (id CHAR(36) PRIMARY KEY, items_enc MEDIUMTEXT)");
    jdbc.execute(
        "CREATE TABLE experience (id CHAR(36) PRIMARY KEY, content_enc MEDIUMTEXT,"
            + " role_enc MEDIUMTEXT, action_enc MEDIUMTEXT, result_enc MEDIUMTEXT)");
    jdbc.update(
        "INSERT INTO inquiry VALUES (1, NULL, ?)", oldCipher.encrypt("저장이 안 돼요"));
    jdbc.update("INSERT INTO inquiry_message VALUES (1, ?)", oldCipher.encrypt("확인해 볼게요"));
    byte[] image = new byte[4096];
    for (int index = 0; index < image.length; index++) {
      image[index] = (byte) (index * 31);
    }
    for (int id = 1; id <= 12; id++) {
      jdbc.update("INSERT INTO inquiry_attachment VALUES (?, ?)", id, oldCipher.encryptBytes(image));
    }
    String lastLetter = null;
    for (int index = 0; index < 45; index++) {
      lastLetter = UUID.randomUUID().toString();
      jdbc.update(
          "INSERT INTO cover_letter VALUES (?, ?)",
          lastLetter,
          oldCipher.encrypt("[{\"answer\":\"답변 " + index + "\"}]"));
    }
    String experience = UUID.randomUUID().toString();
    jdbc.update(
        "INSERT INTO experience VALUES (?, ?, ?, NULL, ?)",
        experience,
        oldCipher.encrypt("경험 내용"),
        oldCipher.encrypt("역할"),
        rotating.encrypt("이미 새 키인 결과"));

    PersonalDataRekeyService service = new PersonalDataRekeyService(jdbc, rotating);

    // 문의 2 + 첨부 12 + 자소서 45 + 경험 2(내용·역할). 비어 있는 행동과 이미 새 키인 결과는 세지 않는다.
    assertThat(service.rekey()).isEqualTo(new PersonalDataRekeyService.Result(61, 0));
    assertThat(service.rekey()).isEqualTo(new PersonalDataRekeyService.Result(0, 0));
    assertThatCode(new PersonalDataRekeyService(jdbc, newOnly)::verifyReadable)
        .doesNotThrowAnyException();
    assertThat(newOnly.decrypt(stored("SELECT content_enc FROM inquiry"))).isEqualTo("저장이 안 돼요");
    assertThat(newOnly.decrypt(stored("SELECT body_enc FROM inquiry_message")))
        .isEqualTo("확인해 볼게요");
    assertThat(
            newOnly.decryptBytes(
                stored("SELECT content_enc FROM inquiry_attachment WHERE id = 12")))
        .isEqualTo(image);
    assertThat(
            newOnly.decrypt(
                jdbc.queryForObject(
                    "SELECT items_enc FROM cover_letter WHERE id = ?", String.class, lastLetter)))
        .isEqualTo("[{\"answer\":\"답변 44\"}]");
    assertThat(newOnly.decrypt(stored("SELECT content_enc FROM experience"))).isEqualTo("경험 내용");
    assertThat(newOnly.decrypt(stored("SELECT role_enc FROM experience"))).isEqualTo("역할");
    assertThat(stored("SELECT action_enc FROM experience")).isNull();
    assertThat(newOnly.decrypt(stored("SELECT result_enc FROM experience")))
        .isEqualTo("이미 새 키인 결과");
  }

  /** 시작 점검은 새 대상에서도 읽을 수 없는 값을 찾아낸다. 값은 알리지 않는다. */
  @Test
  void startupCheckCoversContentColumns() {
    jdbc.execute("CREATE TABLE cover_letter (id CHAR(36) PRIMARY KEY, items_enc MEDIUMTEXT)");
    jdbc.execute(
        "CREATE TABLE inquiry_attachment (id BIGINT PRIMARY KEY, content_enc MEDIUMTEXT)");
    jdbc.update(
        "INSERT INTO cover_letter VALUES (?, ?)",
        UUID.randomUUID().toString(),
        oldCipher.encrypt("[{\"answer\":\"비밀 답변\"}]"));
    jdbc.update(
        "INSERT INTO inquiry_attachment VALUES (1, ?)", oldCipher.encryptBytes(new byte[] {1, 2}));

    assertThatThrownBy(new PersonalDataRekeyService(jdbc, newOnly)::verifyReadable)
        .isInstanceOf(PersonalDataKeyException.class)
        .hasMessageContaining("cover_letter.items_enc 1행")
        .hasMessageContaining("inquiry_attachment.content_enc 1행")
        .hasMessageNotContaining("비밀 답변");
  }

  @Test
  void missingTablesAndColumnsAreSkipped() {
    // 일부 표만 만든 테스트 스키마처럼 대상 표나 컬럼이 없어도 시작 확인과 교체가 실패하지 않는다.
    jdbc.execute("DROP TABLE admin_profile");
    jdbc.execute("DROP TABLE inquiry");
    jdbc.execute("DROP TABLE application_profile");
    jdbc.execute("DROP TABLE app_member");
    jdbc.execute("CREATE TABLE app_member (id BIGINT PRIMARY KEY, email VARCHAR(255))");

    PersonalDataRekeyService service = new PersonalDataRekeyService(jdbc, rotating);

    assertThatCode(service::verifyReadable).doesNotThrowAnyException();
    assertThat(service.rekey()).isEqualTo(new PersonalDataRekeyService.Result(0, 0));
  }

  private void insertOldRows() {
    jdbc.update(
        "INSERT INTO app_member VALUES (1, ?, ?, ?)",
        oldCipher.encrypt("홍길동"),
        oldCipher.encrypt("01012345678"),
        oldCipher.phoneHash("01012345678"));
    jdbc.update(
        "INSERT INTO admin_profile VALUES (9, ?, ?)",
        oldCipher.encrypt("김운영"),
        oldCipher.encrypt("02-123-4567"));
    jdbc.update("INSERT INTO inquiry VALUES (5, ?)", oldCipher.encrypt("owner@example.com"));
    jdbc.update("INSERT INTO application_profile VALUES (1, ?)", oldCipher.encrypt(profile()));
  }

  private static String profile() {
    return "[{\"kind\":\"PERSONAL\",\"values\":{\"address\":\"" + "가".repeat(3000) + "\"}}]";
  }

  private String stored(String sql) {
    return jdbc.queryForObject(sql, String.class);
  }

  private static String key(String raw) {
    return Base64.getEncoder().encodeToString(raw.getBytes(StandardCharsets.US_ASCII));
  }
}
