package com.jobis.api.common.privacy;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 저장된 개인정보 암호문과 검색용 해시를 현재 키에 맞춘다 (ADR-0159).
 *
 * <p>키를 바꿀 때는 새 키를 현재 키로, 옛 키를 이전 키로 설정하고 API를 다시 시작한다. 시작할 때 {@link #rekey()}가 옛 키로 잠근 값을
 * 새 키로 다시 잠그고 해시를 다시 만든다. 교체하는 동안에도 옛 값은 이전 키로 읽을 수 있다. 끝나면 다음 배포에서 이전 키를 뺀다.
 *
 * <p>행을 다시 쓸 때 "아직 현재 키가 아닌 경우에만" 바꾼다. 그사이 회원이 값을 고쳤다면 이미 현재 키로 저장됐으므로 덮어쓰지 않는다. 값은
 * 로그에 남기지 않고 행 수만 남긴다.
 */
@Service
public class PersonalDataRekeyService {

  /** 다시 잠근 암호문 수와 다시 만든 해시 수. */
  public record Result(int reencrypted, int rehashed) {}

  /** 암호문 또는 해시 컬럼 하나. */
  private record Target(String table, String keyColumn, String column) {

    String name() {
      return table + "." + column;
    }
  }

  private record Row(long key, String value) {}

  private static final List<Target> ENCRYPTED =
      List.of(
          new Target("app_member", "id", "real_name_enc"),
          new Target("app_member", "id", "phone_number_enc"),
          new Target("admin_profile", "member_id", "real_name_enc"),
          new Target("admin_profile", "member_id", "work_phone_enc"),
          new Target("inquiry", "id", "reply_email_enc"),
          new Target("application_profile", "member_id", "rows_enc"));
  private static final Target PHONE_HASH = new Target("app_member", "id", "phone_number_hash");
  private static final Target PHONE_SOURCE = new Target("app_member", "id", "phone_number_enc");
  private static final int BATCH_SIZE = 200;

  private final JdbcTemplate jdbc;
  private final PersonalDataCipher cipher;

  public PersonalDataRekeyService(JdbcTemplate jdbc, PersonalDataCipher cipher) {
    this.jdbc = jdbc;
    this.cipher = cipher;
  }

  /**
   * 저장된 값을 모두 설정한 키로 풀 수 있는지 확인한다. 키를 잘못 넣었거나 이전 키를 너무 일찍 뺀 것을 시작할 때 알아내기 위해서다.
   *
   * @throws PersonalDataKeyException 설정에 없는 키로 잠근 값이 남아 있으면. 어느 컬럼에 몇 행인지만 알린다
   */
  public void verifyReadable() {
    List<String> problems = new ArrayList<>();
    for (Target target : ENCRYPTED) {
      if (exists(target)) {
        addProblem(problems, target, countUnknown(target, cipher.cipherPrefixes()));
      }
    }
    if (exists(PHONE_HASH)) {
      addProblem(problems, PHONE_HASH, countUnknown(PHONE_HASH, cipher.hashPrefixes()));
    }
    if (!problems.isEmpty()) {
      throw new PersonalDataKeyException(
          "설정한 키로 읽을 수 없는 개인정보가 있어 시작하지 않습니다: "
              + String.join(", ", problems)
              + ". 키를 바꿨다면 이전 키를 "
              + PersonalDataCipher.PREVIOUS_ENCRYPTION_KEY_ENV
              + "·"
              + PersonalDataCipher.PREVIOUS_HASH_KEY_ENV
              + "에 넣어 주세요 (ADR-0159).");
    }
  }

  /** 현재 키가 아닌 암호문을 다시 잠그고, 현재 키가 아닌 해시를 다시 만든다. 여러 번 실행해도 결과가 같다. */
  public Result rekey() {
    int reencrypted = 0;
    for (Target target : ENCRYPTED) {
      if (exists(target)) {
        reencrypted += reencrypt(target);
      }
    }
    int rehashed = exists(PHONE_HASH) && exists(PHONE_SOURCE) ? rehashPhones() : 0;
    return new Result(reencrypted, rehashed);
  }

  private int reencrypt(Target target) {
    String current = cipher.currentCipherPrefix() + "%";
    String select =
        "SELECT " + target.keyColumn() + ", " + target.column() + " FROM " + target.table()
            + " WHERE " + target.column() + " IS NOT NULL AND " + target.column() + " NOT LIKE ?"
            + " AND " + target.keyColumn() + " > ? ORDER BY " + target.keyColumn()
            + " LIMIT " + BATCH_SIZE;
    String update =
        "UPDATE " + target.table() + " SET " + target.column() + " = ? WHERE "
            + target.keyColumn() + " = ? AND " + target.column() + " NOT LIKE ?";
    int changed = 0;
    long lastKey = Long.MIN_VALUE;
    while (true) {
      List<Row> rows = rows(select, current, lastKey);
      if (rows.isEmpty()) {
        return changed;
      }
      for (Row row : rows) {
        String replaced = cipher.encrypt(cipher.decrypt(row.value()));
        changed += jdbc.update(update, replaced, row.key(), current);
        lastKey = row.key();
      }
    }
  }

  private int rehashPhones() {
    String current = cipher.currentHashPrefix() + "%";
    String select =
        "SELECT id, phone_number_enc FROM app_member"
            + " WHERE phone_number_hash IS NOT NULL AND phone_number_hash NOT LIKE ?"
            + " AND id > ? ORDER BY id LIMIT " + BATCH_SIZE;
    String update =
        "UPDATE app_member SET phone_number_hash = ? WHERE id = ? AND phone_number_hash NOT LIKE ?";
    int changed = 0;
    long lastKey = Long.MIN_VALUE;
    while (true) {
      List<Row> rows = rows(select, current, lastKey);
      if (rows.isEmpty()) {
        return changed;
      }
      for (Row row : rows) {
        if (row.value() == null) {
          throw new PersonalDataCipherException(
              "휴대폰 번호 없이 검색용 해시만 있는 회원이 있습니다 (app_member " + row.key() + ").");
        }
        String replaced = cipher.phoneHash(cipher.decrypt(row.value()));
        changed += jdbc.update(update, replaced, row.key(), current);
        lastKey = row.key();
      }
    }
  }

  private List<Row> rows(String select, String current, long lastKey) {
    return jdbc.query(
        select,
        (result, index) -> new Row(result.getLong(1), result.getString(2)),
        current,
        lastKey);
  }

  /** 알고 있는 키로 만든 값이 아닌 행 수. */
  private int countUnknown(Target target, List<String> knownPrefixes) {
    StringBuilder sql =
        new StringBuilder("SELECT COUNT(*) FROM ")
            .append(target.table())
            .append(" WHERE ")
            .append(target.column())
            .append(" IS NOT NULL");
    List<Object> patterns = new ArrayList<>();
    for (String prefix : knownPrefixes) {
      sql.append(" AND ").append(target.column()).append(" NOT LIKE ?");
      patterns.add(prefix + "%");
    }
    Integer count = jdbc.queryForObject(sql.toString(), Integer.class, patterns.toArray());
    return count == null ? 0 : count;
  }

  private static void addProblem(List<String> problems, Target target, int count) {
    if (count > 0) {
      problems.add(target.name() + " " + count + "행");
    }
  }

  /** 표와 컬럼이 있는지. 일부 표만 만든 테스트 스키마에서는 없는 대상을 건너뛴다. */
  private boolean exists(Target target) {
    Boolean found =
        jdbc.execute(
            (ConnectionCallback<Boolean>) connection -> columnExists(connection, target));
    return Boolean.TRUE.equals(found);
  }

  private static boolean columnExists(Connection connection, Target target) throws SQLException {
    try (ResultSet columns =
        connection
            .getMetaData()
            .getColumns(connection.getCatalog(), null, target.table(), target.column())) {
      while (columns.next()) {
        if (target.table().equalsIgnoreCase(columns.getString("TABLE_NAME"))
            && target.column().equalsIgnoreCase(columns.getString("COLUMN_NAME"))) {
          return true;
        }
      }
      return false;
    }
  }
}
