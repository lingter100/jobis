package com.jobis.api.common.privacy;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

/**
 * 평문으로 저장된 문의·자소서·경험 본문과 문의 첨부를 암호문 컬럼으로 옮긴다 (ADR-0165). V57 마이그레이션이 한 번 실행한다.
 *
 * <p>V54의 {@link PersonalDataBackfill}과 같은 방식이다. 행마다 잠근 값을 다시 읽어 풀어 보고 원래 값과 다르면 실패한다. 실패하면
 * 트랜잭션이 되돌아가 평문은 그대로 남는다. 평문 컬럼은 여기서 지우지 않고 V58이 변환을 확인한 뒤 지운다. 값을 한 행씩 읽어 큰 첨부도
 * 한꺼번에 메모리에 올리지 않는다.
 *
 * <p>이미 적용한 마이그레이션의 일부이므로 develop에 들어간 뒤에는 동작을 바꾸지 않는다.
 */
final class PersonalContentBackfill {

  /** 변환한 행 수. 값은 담지 않는다. */
  record Result(
      int inquiries, int inquiryMessages, int inquiryAttachments, int coverLetters, int experiences) {}

  /**
   * 평문 컬럼과 암호문 컬럼의 짝.
   *
   * @param binary 평문이 파일 내용(바이트)이면 true, 글자면 false
   */
  private record Column(String plain, String encrypted, boolean binary) {

    static Column text(String plain, String encrypted) {
      return new Column(plain, encrypted, false);
    }

    static Column file(String plain, String encrypted) {
      return new Column(plain, encrypted, true);
    }
  }

  private final PersonalDataCipher cipher;

  PersonalContentBackfill(PersonalDataCipher cipher) {
    this.cipher = cipher;
  }

  Result run(Connection connection) throws SQLException {
    int inquiries =
        convert(connection, "inquiry", List.of(Column.text("content", "content_enc")));
    int inquiryMessages =
        convert(connection, "inquiry_message", List.of(Column.text("body", "body_enc")));
    int inquiryAttachments =
        convert(connection, "inquiry_attachment", List.of(Column.file("content", "content_enc")));
    int coverLetters =
        convert(connection, "cover_letter", List.of(Column.text("items_json", "items_enc")));
    int experiences =
        convert(
            connection,
            "experience",
            List.of(
                Column.text("content", "content_enc"),
                Column.text("role", "role_enc"),
                Column.text("action", "action_enc"),
                Column.text("result", "result_enc")));
    return new Result(inquiries, inquiryMessages, inquiryAttachments, coverLetters, experiences);
  }

  /**
   * 한 표의 평문 컬럼을 암호문 컬럼으로 옮긴다. 기본 키는 모두 {@code id}이며 숫자와 글자(UUID)를 가리지 않는다.
   *
   * @return 옮긴 행 수
   */
  private int convert(Connection connection, String table, List<Column> columns)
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

    List<Object> keys = new ArrayList<>();
    try (PreparedStatement statement =
            connection.prepareStatement(
                "SELECT id FROM " + table + " WHERE " + anyPlain + " ORDER BY id");
        ResultSet rows = statement.executeQuery()) {
      while (rows.next()) {
        keys.add(rows.getObject(1));
      }
    }

    try (PreparedStatement read =
            connection.prepareStatement(
                "SELECT " + plainColumns + " FROM " + table + " WHERE id = ?");
        PreparedStatement write =
            connection.prepareStatement(
                "UPDATE " + table + " SET " + assignments + " WHERE id = ?");
        PreparedStatement verify =
            connection.prepareStatement(
                "SELECT " + storedColumns + " FROM " + table + " WHERE id = ?")) {
      for (Object key : keys) {
        List<byte[]> plain = new ArrayList<>();
        read.setObject(1, key);
        try (ResultSet row = read.executeQuery()) {
          if (!row.next()) {
            throw failure(table, key, "행을 다시 찾지 못했습니다");
          }
          for (int index = 0; index < columns.size(); index++) {
            plain.add(readPlain(row, index + 1, columns.get(index)));
          }
        }

        int parameter = 1;
        for (byte[] value : plain) {
          write.setString(parameter++, cipher.encryptBytes(value));
        }
        write.setObject(parameter, key);
        if (write.executeUpdate() != 1) {
          throw failure(table, key, "한 행이 아닌 수가 바뀌었습니다");
        }

        verify.setObject(1, key);
        try (ResultSet row = verify.executeQuery()) {
          if (!row.next()) {
            throw failure(table, key, "저장한 행을 찾지 못했습니다");
          }
          for (int index = 0; index < columns.size(); index++) {
            byte[] restored = cipher.decryptBytes(row.getString(index + 1));
            if (!Arrays.equals(plain.get(index), restored)) {
              throw failure(table, key, columns.get(index).encrypted() + "를 풀면 원래 값과 다릅니다");
            }
          }
        }
      }
    }
    return keys.size();
  }

  /** 평문을 바이트로 읽는다. 글자는 UTF-8 바이트로 바꾼다. 이는 {@link PersonalDataCipher#encrypt}가 잠그는 값과 같다. */
  private static byte[] readPlain(ResultSet row, int index, Column column) throws SQLException {
    if (column.binary()) {
      return row.getBytes(index);
    }
    String text = row.getString(index);
    return text == null ? null : text.getBytes(StandardCharsets.UTF_8);
  }

  /** 어느 표의 어느 행인지만 알린다. 값은 넣지 않는다. */
  private static IllegalStateException failure(String table, Object key, String reason) {
    return new IllegalStateException(
        "개인정보 암호화 변환을 중단합니다. " + table + " " + key + ": " + reason + ".");
  }
}
