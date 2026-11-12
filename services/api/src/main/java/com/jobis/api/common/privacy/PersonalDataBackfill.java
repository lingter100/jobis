package com.jobis.api.common.privacy;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * 평문으로 저장된 개인정보를 암호문 컬럼으로 옮긴다 (ADR-0159). V54 마이그레이션이 한 번 실행한다.
 *
 * <p>행마다 잠근 값을 다시 읽어 풀어 보고 원래 값과 다르면 실패한다. 실패하면 트랜잭션이 되돌아가 평문은 그대로 남는다. 평문 컬럼은 여기서
 * 지우지 않고 V55가 변환을 확인한 뒤 지운다.
 *
 * <p>이미 적용한 마이그레이션의 일부이므로 develop에 들어간 뒤에는 동작을 바꾸지 않는다.
 */
final class PersonalDataBackfill {

  /** 변환한 행 수. 값은 담지 않는다. */
  record Result(int members, int adminProfiles, int inquiries, int applicationProfiles) {}

  /** 평문 컬럼과 암호문 컬럼의 짝. */
  private record Column(String plain, String encrypted) {}

  private final PersonalDataCipher cipher;

  PersonalDataBackfill(PersonalDataCipher cipher) {
    this.cipher = cipher;
  }

  Result run(Connection connection) throws SQLException {
    int members =
        convert(
            connection,
            "app_member",
            "id",
            List.of(
                new Column("real_name", "real_name_enc"),
                new Column("phone_number", "phone_number_enc")),
            "phone_number",
            "phone_number_hash");
    int adminProfiles =
        convert(
            connection,
            "admin_profile",
            "member_id",
            List.of(
                new Column("real_name", "real_name_enc"),
                new Column("work_phone", "work_phone_enc")),
            null,
            null);
    int inquiries =
        convert(
            connection,
            "inquiry",
            "id",
            List.of(new Column("reply_email", "reply_email_enc")),
            null,
            null);
    int applicationProfiles =
        convert(
            connection,
            "application_profile",
            "member_id",
            List.of(new Column("rows_json", "rows_enc")),
            null,
            null);
    return new Result(members, adminProfiles, inquiries, applicationProfiles);
  }

  /**
   * 한 표의 평문 컬럼을 암호문 컬럼으로 옮긴다.
   *
   * @param hashSource 검색용 해시를 만들 평문 컬럼. 없으면 null
   * @param hashColumn 해시를 넣을 컬럼. 없으면 null
   * @return 옮긴 행 수
   */
  private int convert(
      Connection connection,
      String table,
      String keyColumn,
      List<Column> columns,
      String hashSource,
      String hashColumn)
      throws SQLException {
    String plainColumns = columns.stream().map(Column::plain).collect(Collectors.joining(", "));
    String anyPlain =
        columns.stream()
            .map(column -> column.plain() + " IS NOT NULL")
            .collect(Collectors.joining(" OR "));
    String assignments =
        columns.stream()
            .map(column -> column.encrypted() + " = ?")
            .collect(Collectors.joining(", "));
    String storedColumns =
        columns.stream().map(Column::encrypted).collect(Collectors.joining(", "));
    if (hashColumn != null) {
      assignments += ", " + hashColumn + " = ?";
      storedColumns += ", " + hashColumn;
    }

    List<Long> keys = new ArrayList<>();
    try (PreparedStatement statement =
            connection.prepareStatement(
                "SELECT " + keyColumn + " FROM " + table + " WHERE " + anyPlain
                    + " ORDER BY " + keyColumn);
        ResultSet rows = statement.executeQuery()) {
      while (rows.next()) {
        keys.add(rows.getLong(1));
      }
    }

    try (PreparedStatement read =
            connection.prepareStatement(
                "SELECT " + plainColumns + " FROM " + table + " WHERE " + keyColumn + " = ?");
        PreparedStatement write =
            connection.prepareStatement(
                "UPDATE " + table + " SET " + assignments + " WHERE " + keyColumn + " = ?");
        PreparedStatement verify =
            connection.prepareStatement(
                "SELECT " + storedColumns + " FROM " + table + " WHERE " + keyColumn + " = ?")) {
      for (Long key : keys) {
        List<String> plain = new ArrayList<>();
        read.setLong(1, key);
        try (ResultSet row = read.executeQuery()) {
          if (!row.next()) {
            throw failure(table, key, "행을 다시 찾지 못했습니다");
          }
          for (int index = 1; index <= columns.size(); index++) {
            plain.add(row.getString(index));
          }
        }
        String hash = null;
        if (hashColumn != null) {
          hash = cipher.phoneHash(plain.get(indexOf(columns, hashSource)));
        }

        int parameter = 1;
        for (String value : plain) {
          write.setString(parameter++, cipher.encrypt(value));
        }
        if (hashColumn != null) {
          write.setString(parameter++, hash);
        }
        write.setLong(parameter, key);
        if (write.executeUpdate() != 1) {
          throw failure(table, key, "한 행이 아닌 수가 바뀌었습니다");
        }

        verify.setLong(1, key);
        try (ResultSet row = verify.executeQuery()) {
          if (!row.next()) {
            throw failure(table, key, "저장한 행을 찾지 못했습니다");
          }
          for (int index = 0; index < columns.size(); index++) {
            if (!Objects.equals(plain.get(index), cipher.decrypt(row.getString(index + 1)))) {
              throw failure(table, key, columns.get(index).encrypted() + "를 풀면 원래 값과 다릅니다");
            }
          }
          if (hashColumn != null && !Objects.equals(hash, row.getString(columns.size() + 1))) {
            throw failure(table, key, hashColumn + "가 다르게 저장됐습니다");
          }
        }
      }
    }
    return keys.size();
  }

  private static int indexOf(List<Column> columns, String plain) {
    for (int index = 0; index < columns.size(); index++) {
      if (columns.get(index).plain().equals(plain)) {
        return index;
      }
    }
    throw new IllegalArgumentException("해시를 만들 컬럼이 변환 대상에 없습니다: " + plain);
  }

  /** 어느 표의 어느 행인지만 알린다. 값은 넣지 않는다. */
  private static IllegalStateException failure(String table, Long key, String reason) {
    return new IllegalStateException(
        "개인정보 암호화 변환을 중단합니다. " + table + " " + key + ": " + reason + ".");
  }
}
