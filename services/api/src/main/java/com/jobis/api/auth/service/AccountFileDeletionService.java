package com.jobis.api.auth.service;

import com.jobis.api.careermaterial.MaterialStorage;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
@EnableScheduling
public class AccountFileDeletionService {

  private final JdbcTemplate jdbc;
  private final MaterialStorage storage;
  private final Clock clock;

  public AccountFileDeletionService(JdbcTemplate jdbc, MaterialStorage storage, Clock clock) {
    this.jdbc = jdbc;
    this.storage = storage;
    this.clock = clock;
  }

  public void deletePendingForMember(Long memberId) {
    if (!tableExists("account_file_deletion")) return;
    List<Map<String, Object>> rows =
        jdbc.queryForList(
            "SELECT id,storage_key FROM account_file_deletion "
                + "WHERE member_id=? AND completed_at IS NULL ORDER BY id LIMIT 100",
            memberId);
    delete(rows);
  }

  @Scheduled(fixedDelayString = "${ACCOUNT_FILE_DELETE_DELAY_MS:300000}", initialDelay = 60000)
  public void retryPending() {
    if (!tableExists("account_file_deletion")) return;
    delete(
        jdbc.queryForList(
            "SELECT id,storage_key FROM account_file_deletion "
                + "WHERE completed_at IS NULL ORDER BY id LIMIT 100"));
  }

  private void delete(List<Map<String, Object>> rows) {
    for (Map<String, Object> row : rows) {
      long id = ((Number) row.get("id")).longValue();
      try {
        storage.remove((String) row.get("storage_key"));
        jdbc.update(
            "UPDATE account_file_deletion SET attempts=attempts+1,completed_at=? "
                + "WHERE id=? AND completed_at IS NULL",
            Timestamp.from(clock.instant()),
            id);
      } catch (RuntimeException exception) {
        jdbc.update(
            "UPDATE account_file_deletion SET attempts=attempts+1 "
                + "WHERE id=? AND completed_at IS NULL",
            id);
      }
    }
  }

  private boolean tableExists(String expected) {
    Boolean exists =
        jdbc.execute(
            (ConnectionCallback<Boolean>)
                connection -> {
                  try (var tables =
                      connection
                          .getMetaData()
                          .getTables(connection.getCatalog(), null, "%", new String[] {"TABLE"})) {
                    while (tables.next()) {
                      if (expected.equalsIgnoreCase(tables.getString("TABLE_NAME"))) return true;
                    }
                    return false;
                  }
                });
    return Boolean.TRUE.equals(exists);
  }
}
