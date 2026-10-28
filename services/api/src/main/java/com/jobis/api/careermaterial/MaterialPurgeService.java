package com.jobis.api.careermaterial;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** 휴지통 자료를 정리하며 다른 기능이 참조한 원본은 보존한다. */
@Service
public class MaterialPurgeService {
  private final JdbcTemplate jdbc;
  private final MaterialStorage storage;
  private final Clock clock;
  private final TransactionTemplate transaction;

  public MaterialPurgeService(
      JdbcTemplate jdbc, MaterialStorage storage, Clock clock, PlatformTransactionManager manager) {
    this.jdbc = jdbc;
    this.storage = storage;
    this.clock = clock;
    this.transaction = new TransactionTemplate(manager);
  }

  public int purgeExpired() {
    var cutoff = Timestamp.from(clock.instant().minus(Duration.ofDays(7)));
    var candidates =
        jdbc.queryForList(
            "SELECT id,member_id FROM career_material WHERE (deleted_at<=? OR purged_at IS NOT"
                + " NULL) AND purge_completed_at IS NULL ORDER BY deleted_at LIMIT 20",
            cutoff);
    int completed = 0;
    for (var candidate : candidates) {
      String id = (String) candidate.get("id");
      long owner = ((Number) candidate.get("member_id")).longValue();
      var keys = transaction.execute(status -> prepare(id, owner, cutoff, null));
      if (keys == null) continue;
      complete(id, owner, keys);
      completed++;
    }
    return completed;
  }

  public void deletePermanently(long owner, UUID id, long revision) {
    if (revision < 0) throw MaterialService.conflict();
    var keys = transaction.execute(status -> prepare(id.toString(), owner, null, revision));
    if (keys != null) complete(id.toString(), owner, keys);
  }

  private void complete(String id, long owner, List<String> keys) {
    // 접근 차단을 먼저 커밋하고 실패·중단 후 같은 암호문만 재시도한다.
    for (String key : keys) storage.remove(key);
    jdbc.update(
        "UPDATE career_material SET purge_completed_at=? WHERE id=? AND member_id=? AND purged_at"
            + " IS NOT NULL",
        Timestamp.from(clock.instant()),
        id,
        owner);
  }

  private List<String> prepare(String id, long owner, Timestamp cutoff, Long revision) {
    jdbc.queryForList("SELECT id FROM app_member WHERE id=? FOR UPDATE", Long.class, owner);
    var rows =
        jdbc.query(
            "SELECT deleted_at,purged_at,purge_completed_at,revision FROM career_material WHERE"
                + " id=? AND member_id=? FOR UPDATE",
            (rs, rowNum) ->
                new PurgeState(
                    rs.getTimestamp("deleted_at"),
                    rs.getTimestamp("purged_at"),
                    rs.getTimestamp("purge_completed_at"),
                    rs.getLong("revision")),
            id,
            owner);
    if (rows.isEmpty()) {
      if (revision != null) throw MaterialService.notFound();
      return null;
    }
    var row = rows.getFirst();
    boolean started = row.purgedAt() != null;
    if (revision != null) {
      long currentRevision = row.revision();
      if (currentRevision != revision + (started ? 1 : 0)) throw MaterialService.conflict();
      if (row.deletedAt() == null)
        throw new MaterialException(
            HttpStatus.CONFLICT, "MATERIAL_NOT_IN_TRASH", "휴지통으로 이동한 자료만 영구 삭제할 수 있습니다.");
    } else if (row.deletedAt() == null || (!started && row.deletedAt().after(cutoff))) return null;
    if (row.completedAt() != null) return null;
    if (started) {
      return jdbc.queryForList(
          "SELECT f.storage_key FROM career_material_file v JOIN attachment_file f ON"
              + " f.id=v.file_id AND f.member_id=v.member_id WHERE v.material_id=? AND"
              + " v.member_id=? AND f.upload_status='PURGED'",
          String.class,
          id,
          owner);
    }
    var refs = references();
    var files =
        jdbc.queryForList(
            "SELECT f.id,f.storage_key,f.upload_status FROM career_material_file v JOIN"
                + " attachment_file f ON f.id=v.file_id AND f.member_id=v.member_id WHERE"
                + " v.material_id=? FOR UPDATE",
            id);
    var removable = new ArrayList<String>();
    for (var file : files) {
      String fileId = (String) file.get("id");
      boolean referenced = refs.stream().anyMatch(ref -> isReferenced(ref, id, fileId));
      if (referenced) {
        if (revision != null)
          throw new MaterialException(
              HttpStatus.CONFLICT,
              "MATERIAL_IN_USE",
              "경험 등 다른 자료에서 사용 중인 첨부파일이 있습니다. 연결을 해제한 뒤 영구 삭제해 주세요.");
        continue;
      }
      jdbc.update(
          "UPDATE attachment_file SET"
              + " upload_status='PURGED',display_name='',deleted_at=COALESCE(deleted_at,?),updated_at=?"
              + " WHERE id=? AND member_id=?",
          Timestamp.from(clock.instant()),
          Timestamp.from(clock.instant()),
          fileId,
          owner);
      removable.add((String) file.get("storage_key"));
    }
    jdbc.update(
        "UPDATE career_material SET"
            + " purged_at=?,title='',issuer=NULL,occurred_on=NULL,expires_on=NULL,credential_number=NULL,description=NULL,link_url=NULL,is_primary=FALSE,revision=revision+1,updated_at=?"
            + " WHERE id=? AND member_id=?",
        Timestamp.from(clock.instant()),
        Timestamp.from(clock.instant()),
        id,
        owner);
    return removable;
  }

  private record Reference(String table, String column) {}

  private record PurgeState(
      Timestamp deletedAt, Timestamp purgedAt, Timestamp completedAt, long revision) {}

  private List<Reference> references() {
    return jdbc.execute(
        (ConnectionCallback<List<Reference>>)
            connection -> {
              List<Reference> result = new ArrayList<>();
              try (var keys =
                  connection
                      .getMetaData()
                      .getExportedKeys(connection.getCatalog(), null, "attachment_file")) {
                while (keys.next()) {
                  if (!"id".equalsIgnoreCase(keys.getString("PKCOLUMN_NAME"))) continue;
                  String table = keys.getString("FKTABLE_NAME"),
                      column = keys.getString("FKCOLUMN_NAME");
                  if (!table.matches("[A-Za-z0-9_]+") || !column.matches("[A-Za-z0-9_]+"))
                    throw MaterialStorage.unavailable();
                  result.add(new Reference(table, column));
                }
              }
              // 메타데이터를 확인하지 못한 환경은 원본을 삭제하지 않는다.
              if (result.isEmpty()) throw MaterialStorage.unavailable();
              return result;
            });
  }

  private boolean isReferenced(Reference ref, String materialId, String fileId) {
    String sql = "SELECT COUNT(*) FROM `" + ref.table() + "` WHERE `" + ref.column() + "`=?";
    if (ref.table().equalsIgnoreCase("career_material")) {
      return jdbc.queryForObject(sql + " AND id<>?", Long.class, fileId, materialId) > 0;
    }
    if (ref.table().equalsIgnoreCase("career_material_file")) {
      return jdbc.queryForObject(sql + " AND material_id<>?", Long.class, fileId, materialId) > 0;
    }
    return jdbc.queryForObject(sql, Long.class, fileId) > 0;
  }
}
