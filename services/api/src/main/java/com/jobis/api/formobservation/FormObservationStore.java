package com.jobis.api.formobservation;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class FormObservationStore {
  private final JdbcTemplate jdbc;
  private final Clock clock;

  public FormObservationStore(JdbcTemplate jdbc, Clock clock) { this.jdbc = jdbc; this.clock = clock; }

  @Transactional
  public Map<String, Object> save(byte[] body, String key) {
    var value = FormObservationValidator.validate(body, key, clock.instant());
    try {
      jdbc.update("""
          INSERT INTO application_form_observation
          (observation_id,source_key,form_revision,observed_at,payload,created_at) VALUES (?,?,?,?,?,?)
          """, value.id(), value.source(), value.revision(), Timestamp.from(value.observedAt()),
          value.canonical(), Timestamp.from(clock.instant()));
    } catch (DuplicateKeyException duplicate) {
      // 동시 재전송도 현재 행을 잠가 확인한다. 처음 저장된 관찰은 덮어쓰지 않는다.
      String stored = jdbc.queryForObject(
          "SELECT payload FROM application_form_observation WHERE observation_id=? FOR UPDATE", String.class, value.id());
      if (!value.canonical().equals(stored)) throw new Conflict();
    }
    return Map.of("status", "stored", "observationId", value.id(), "observationSha256", value.id());
  }

  @Transactional(readOnly = true)
  public Map<String, Object> get(String id) {
    if (!id.matches("[0-9a-f]{64}")) throw new Missing();
    List<String> rows = jdbc.query("SELECT payload FROM application_form_observation WHERE observation_id=?",
        (rs, n) -> rs.getString(1), id);
    if (rows.isEmpty()) throw new Missing();
    return Map.of("observationId", id, "observation", FormObservationValidator.read(rows.getFirst()));
  }

  static class Conflict extends RuntimeException {}
  static class Missing extends RuntimeException {}
}
