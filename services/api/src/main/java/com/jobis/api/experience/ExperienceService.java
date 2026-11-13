package com.jobis.api.experience;

import com.jobis.api.common.privacy.PersonalDataCipher;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class ExperienceService {
  private final JdbcTemplate jdbc;
  private final Clock clock;
  // 내용·역할·행동·결과는 DB에 암호문으로만 둔다. 쓸 때 잠그고 읽을 때 푼다 (ADR-0161)
  private final PersonalDataCipher cipher;

  public ExperienceService(JdbcTemplate jdbc, Clock clock, PersonalDataCipher cipher) {
    this.jdbc = jdbc;
    this.clock = clock;
    this.cipher = cipher;
  }

  @Transactional(readOnly = true)
  public List<ExperienceView> list(long memberId) {
    return jdbc
        .queryForList(
            "SELECT id FROM experience WHERE member_id = ? AND deleted_at IS NULL ORDER BY"
                + " updated_at DESC, id",
            String.class,
            memberId)
        .stream()
        .map(id -> get(memberId, id))
        .toList();
  }

  @Transactional(readOnly = true)
  public ExperienceView get(long memberId, String id) {
    var rows =
        jdbc.query(
            "SELECT * FROM experience WHERE member_id = ? AND id = ? AND deleted_at IS NULL",
            (rs, row) ->
                new ExperienceView(
                    rs.getString("id"),
                    rs.getString("title"),
                    cipher.decrypt(rs.getString("content_enc")),
                    rs.getObject("start_ym", java.time.LocalDate.class),
                    rs.getObject("end_ym", java.time.LocalDate.class),
                    cipher.decrypt(rs.getString("role_enc")),
                    cipher.decrypt(rs.getString("action_enc")),
                    cipher.decrypt(rs.getString("result_enc")),
                    List.of(),
                    rs.getLong("revision"),
                    rs.getTimestamp("created_at").toInstant(),
                    rs.getTimestamp("updated_at").toInstant()),
            memberId,
            id);
    if (rows.isEmpty())
      throw new ExperienceException(HttpStatus.NOT_FOUND, "EXPERIENCE_NOT_FOUND", "경험을 찾을 수 없습니다.");
    var row = rows.getFirst();
    var skills =
        jdbc.queryForList(
            "SELECT name FROM experience_skill WHERE member_id = ? AND experience_id = ? ORDER BY"
                + " name",
            String.class,
            memberId,
            id);
    return new ExperienceView(
        row.id(),
        row.title(),
        row.content(),
        row.startYm(),
        row.endYm(),
        row.role(),
        row.action(),
        row.result(),
        skills,
        row.revision(),
        row.createdAt(),
        row.updatedAt());
  }

  public ExperienceView create(long memberId, ExperienceInput input) {
    if (input.revision() != 0) throw conflict();
    // 같은 요청을 재전송해도 별도 경험을 중복 생성하지 않는다.
    var exists =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM experience WHERE id = ?", Long.class, input.id().toString());
    if (exists != null && exists > 0) {
      var previous = get(memberId, input.id().toString());
      if (previous.revision() == 0
          && previous.title().equals(input.title())
          && previous.content().equals(input.content())
          && java.util.Objects.equals(previous.startYm(), input.startYm())
          && java.util.Objects.equals(previous.endYm(), input.endYm())
          && java.util.Objects.equals(previous.role(), input.role())
          && java.util.Objects.equals(previous.action(), input.action())
          && java.util.Objects.equals(previous.result(), input.result())
          && new java.util.HashSet<>(previous.skills())
              .equals(new java.util.HashSet<>(input.skills()))) return previous;
      throw conflict();
    }
    var now = Timestamp.from(clock.instant());
    jdbc.update(
        """
        INSERT INTO experience
        (id, member_id, title, content_enc, start_ym, end_ym, role_enc, action_enc, result_enc, source, created_at, updated_at, revision)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'MANUAL', ?, ?, 0)
        """,
        input.id().toString(),
        memberId,
        input.title(),
        cipher.encrypt(input.content()),
        input.startYm(),
        input.endYm(),
        cipher.encrypt(input.role()),
        cipher.encrypt(input.action()),
        cipher.encrypt(input.result()),
        now,
        now);
    replaceSkills(memberId, input.id().toString(), input.skills());
    return get(memberId, input.id().toString());
  }

  public ExperienceView update(long memberId, UUID id, ExperienceInput input) {
    get(memberId, id.toString());
    if (!id.equals(input.id())) throw conflict();
    int changed =
        jdbc.update(
            """
            UPDATE experience SET title = ?, content_enc = ?, start_ym = ?, end_ym = ?, role_enc = ?,
              action_enc = ?, result_enc = ?, updated_at = ?, revision = revision + 1
            WHERE member_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL
            """,
            input.title(),
            cipher.encrypt(input.content()),
            input.startYm(),
            input.endYm(),
            cipher.encrypt(input.role()),
            cipher.encrypt(input.action()),
            cipher.encrypt(input.result()),
            Timestamp.from(clock.instant()),
            memberId,
            id.toString(),
            input.revision());
    if (changed != 1) throw conflict();
    replaceSkills(memberId, id.toString(), input.skills());
    return get(memberId, id.toString());
  }

  public void delete(long memberId, UUID id, long revision) {
    get(memberId, id.toString());
    var now = Timestamp.from(clock.instant());
    int changed =
        jdbc.update(
            """
            UPDATE experience SET deleted_at = ?, updated_at = ?, revision = revision + 1
            WHERE member_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL
            """,
            now,
            now,
            memberId,
            id.toString(),
            revision);
    if (changed != 1) throw conflict();
  }

  private void replaceSkills(long memberId, String id, List<String> skills) {
    jdbc.update(
        "DELETE FROM experience_skill WHERE member_id = ? AND experience_id = ?", memberId, id);
    // MySQL의 대소문자 비구분 중복 키도 트랜잭션 전체 실패로 처리한다.
    for (String skill : skills.stream().distinct().toList()) {
      jdbc.update(
          "INSERT INTO experience_skill (member_id, experience_id, name, created_at) VALUES (?, ?,"
              + " ?, ?)",
          memberId,
          id,
          skill,
          Timestamp.from(clock.instant()));
    }
  }

  private ExperienceException conflict() {
    return new ExperienceException(
        HttpStatus.CONFLICT,
        "EXPERIENCE_REVISION_CONFLICT",
        "다른 변경이 있습니다. 최신 경험을 불러와 비교한 뒤 저장해 주세요.");
  }
}
