package com.jobis.api.careermaterial;

import java.sql.*;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

@Service
@Transactional
public class MaterialService {
  private final JdbcTemplate jdbc;
  private final MaterialStorage storage;
  private final Clock clock;
  private final long quota;

  public MaterialService(
      JdbcTemplate jdbc,
      MaterialStorage storage,
      Clock clock,
      @Value("${CAREER_MEMBER_QUOTA_BYTES:536870912}") long quota) {
    if (quota < MaterialStorage.MAX_BYTES) throw new IllegalArgumentException("파일 보관 한도가 너무 작습니다.");
    this.jdbc = jdbc;
    this.storage = storage;
    this.clock = clock;
    this.quota = quota;
  }

  @Transactional(readOnly = true)
  public List<MaterialView> list(long owner, boolean deleted) {
    return jdbc
        .queryForList(
            "SELECT id FROM career_material WHERE member_id=? AND purged_at IS NULL AND deleted_at"
                + " IS "
                + (deleted ? "NOT NULL" : "NULL")
                + " ORDER BY updated_at DESC,id",
            String.class,
            owner)
        .stream()
        .map(id -> get(owner, id))
        .toList();
  }

  @Transactional(readOnly = true)
  public MaterialView get(long owner, String id) {
    var rows =
        jdbc.query(
            "SELECT * FROM career_material WHERE member_id=? AND id=? AND purged_at IS NULL",
            (rs, n) -> {
              Instant deleted = instant(rs, "deleted_at");
              return new MaterialView(
                  rs.getString("id"),
                  MaterialInput.Category.valueOf(rs.getString("category")),
                  rs.getString("title"),
                  rs.getString("issuer"),
                  rs.getObject("occurred_on", LocalDate.class),
                  rs.getObject("expires_on", LocalDate.class),
                  rs.getString("credential_number"),
                  rs.getString("description"),
                  rs.getString("link_url"),
                  rs.getBoolean("is_primary"),
                  rs.getLong("revision"),
                  instant(rs, "created_at"),
                  instant(rs, "updated_at"),
                  deleted,
                  deleted == null ? null : deleted.plus(Duration.ofDays(7)),
                  file(owner, id, rs.getString("current_file_id")),
                  jdbc.queryForObject(
                      "SELECT COUNT(*) FROM career_material_file WHERE member_id=? AND"
                          + " material_id=?",
                      Integer.class,
                      owner,
                      id));
            },
            owner,
            id);
    if (rows.isEmpty()) throw notFound();
    return rows.getFirst();
  }

  public MaterialView create(long owner, MaterialInput input, MultipartFile file) {
    if (input.revision() != 0) throw conflict();
    try (var upload = storage.validate(file, input.category())) {
      lockOwner(owner);
      String id = input.id().toString();
      if (jdbc.queryForObject("SELECT COUNT(*) FROM career_material WHERE id=?", Long.class, id)
          > 0) {
        var previous = get(owner, id);
        if (previous.deletedAt() == null
            && previous.revision() == 0
            && matches(previous, input)
            && matches(previous.currentFile(), upload)) return previous;
        throw conflict();
      }
      if (jdbc.queryForObject(
              "SELECT COUNT(*) FROM career_material WHERE member_id=? AND purged_at IS NULL",
              Long.class,
              owner)
          >= 200) {
        throw new MaterialException(
            HttpStatus.CONFLICT,
            "MATERIAL_LIMIT_EXCEEDED",
            "이력 자료는 휴지통을 포함해 최대 200개까지 보관할 수 있습니다.");
      }
      checkQuota(owner, upload.bytes().length);
      String fileId = UUID.randomUUID().toString();
      persistFile(owner, fileId, input.category(), upload);
      if (input.isPrimary()) clearPrimary(owner);
      var now = Timestamp.from(clock.instant());
      jdbc.update(
          """
          INSERT INTO career_material
          (id,member_id,category,title,issuer,occurred_on,expires_on,credential_number,description,link_url,is_primary,current_file_id,revision,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)
          """,
          id,
          owner,
          input.category().name(),
          input.title().trim(),
          optional(input.issuer()),
          input.occurredOn(),
          input.expiresOn(),
          optional(input.credentialNumber()),
          optional(input.description()),
          optional(input.linkUrl()),
          input.isPrimary(),
          fileId,
          now,
          now);
      jdbc.update(
          "INSERT INTO career_material_file (member_id,material_id,file_id,version_number) VALUES"
              + " (?,?,?,1)",
          owner,
          id,
          fileId);
      return get(owner, id);
    }
  }

  public MaterialView update(long owner, UUID id, MaterialInput input) {
    lockOwner(owner);
    var previous = active(owner, id.toString());
    // 명시하지 않았던 어학 증빙의 용도만 정정한다. 원본 파일과 파일 버전은 유지한다.
    boolean confirmsLanguagePurpose = previous.category() == MaterialInput.Category.OTHER
        && input.category() == MaterialInput.Category.LANGUAGE_TEST;
    if (!id.equals(input.id())
        || previous.revision() != input.revision()
        || previous.category() != input.category() && !confirmsLanguagePurpose) throw conflict();
    if (input.isPrimary()) clearPrimary(owner, id.toString());
    jdbc.update(
        """
        UPDATE career_material SET category=?,title=?,issuer=?,occurred_on=?,expires_on=?,credential_number=?,description=?,link_url=?,is_primary=?,revision=revision+1,updated_at=?
        WHERE member_id=? AND id=? AND revision=?
        """,
        input.category().name(),
        input.title().trim(),
        optional(input.issuer()),
        input.occurredOn(),
        input.expiresOn(),
        optional(input.credentialNumber()),
        optional(input.description()),
        optional(input.linkUrl()),
        input.isPrimary(),
        Timestamp.from(clock.instant()),
        owner,
        id.toString(),
        input.revision());
    return get(owner, id.toString());
  }

  public MaterialView replace(
      long owner, UUID id, MaterialInput.Replacement input, MultipartFile file) {
    // MySQL REPEATABLE READ의 일관 읽기 스냅샷보다 회원 잠금을 먼저 획득한다.
    lockOwner(owner);
    var previous = active(owner, id.toString());
    try (var upload = storage.validate(file, previous.category())) {
      String fileId = input.id().toString();
      if (jdbc.queryForObject(
              "SELECT COUNT(*) FROM career_material_file WHERE member_id=? AND material_id=? AND"
                  + " file_id=?",
              Long.class,
              owner,
              id.toString(),
              fileId)
          > 0) {
        if (matches(file(owner, id.toString(), fileId), upload)) return previous;
        throw conflict();
      }
      if (previous.revision() != input.revision()) throw conflict();
      if (previous.versionCount() >= 100)
        throw new MaterialException(
            HttpStatus.CONFLICT,
            "MATERIAL_VERSION_LIMIT",
            "한 자료에는 최대 100개 파일 버전을 보관할 수 있습니다. 새 자료로 등록해 주세요.");
      checkQuota(owner, upload.bytes().length);
      persistFile(owner, fileId, previous.category(), upload);
      jdbc.update(
          "INSERT INTO career_material_file (member_id,material_id,file_id,version_number) VALUES"
              + " (?,?,?,?)",
          owner,
          id.toString(),
          fileId,
          previous.versionCount() + 1);
      jdbc.update(
          "UPDATE career_material SET current_file_id=?,revision=revision+1,updated_at=? WHERE"
              + " member_id=? AND id=?",
          fileId,
          Timestamp.from(clock.instant()),
          owner,
          id.toString());
      return get(owner, id.toString());
    }
  }

  public void delete(long owner, UUID id, long revision) {
    lockOwner(owner);
    var previous = get(owner, id.toString());
    if (previous.deletedAt() != null && previous.revision() == revision + 1) return;
    if (previous.deletedAt() != null || previous.revision() != revision) throw conflict();
    var now = Timestamp.from(clock.instant());
    jdbc.update(
        "UPDATE career_material SET deleted_at=?,updated_at=?,is_primary=FALSE,revision=revision+1"
            + " WHERE member_id=? AND id=?",
        now,
        now,
        owner,
        id.toString());
  }

  public MaterialView restore(long owner, UUID id, long revision) {
    lockOwner(owner);
    var previous = get(owner, id.toString());
    if (previous.deletedAt() == null && previous.revision() == revision + 1) return previous;
    if (previous.deletedAt() == null || previous.revision() != revision) throw conflict();
    if (!previous.purgeAfter().isAfter(clock.instant()))
      throw new MaterialException(HttpStatus.GONE, "MATERIAL_RESTORE_EXPIRED", "7일의 복원 기간이 지났습니다.");
    jdbc.update(
        "UPDATE career_material SET deleted_at=NULL,updated_at=?,revision=revision+1 WHERE"
            + " member_id=? AND id=?",
        Timestamp.from(clock.instant()),
        owner,
        id.toString());
    return get(owner, id.toString());
  }

  @Transactional(readOnly = true)
  public List<MaterialView.FileView> versions(long owner, UUID id) {
    active(owner, id.toString());
    return jdbc
        .queryForList(
            "SELECT file_id FROM career_material_file WHERE member_id=? AND material_id=? ORDER BY"
                + " version_number DESC",
            String.class,
            owner,
            id.toString())
        .stream()
        .map(fileId -> file(owner, id.toString(), fileId))
        .toList();
  }

  @Transactional(readOnly = true)
  public Download download(long owner, UUID id, UUID fileId) {
    active(owner, id.toString());
    var metadata = file(owner, id.toString(), fileId.toString());
    var keys =
        jdbc.queryForList(
            "SELECT storage_key FROM attachment_file WHERE member_id=? AND id=? AND"
                + " upload_status='READY'",
            String.class,
            owner,
            fileId.toString());
    if (keys.isEmpty()) throw notFound();
    return new Download(
        metadata, storage.read(keys.getFirst(), metadata.sizeBytes(), metadata.sha256()));
  }

  public record Download(MaterialView.FileView metadata, MaterialStorage.Content content)
      implements AutoCloseable {
    @Override
    public void close() {
      content.close();
    }
  }

  private MaterialView active(long owner, String id) {
    var material = get(owner, id);
    if (material.deletedAt() != null) throw notFound();
    return material;
  }

  private MaterialView.FileView file(long owner, String id, String fileId) {
    var rows =
        jdbc.query(
            """
            SELECT f.*,v.version_number FROM career_material_file v JOIN attachment_file f ON f.member_id=v.member_id AND f.id=v.file_id
            WHERE v.member_id=? AND v.material_id=? AND v.file_id=?
            """,
            (rs, n) ->
                new MaterialView.FileView(
                    rs.getString("id"),
                    rs.getString("display_name"),
                    rs.getString("mime_type"),
                    rs.getLong("size_bytes"),
                    rs.getString("content_hash"),
                    rs.getInt("version_number"),
                    instant(rs, "created_at")),
            owner,
            id,
            fileId);
    if (rows.isEmpty()) throw notFound();
    return rows.getFirst();
  }

  private void persistFile(
      long owner, String id, MaterialInput.Category category, MaterialStorage.Upload upload) {
    String key = storage.publish(owner, upload);
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void afterCompletion(int status) {
            if (status != STATUS_COMMITTED) storage.remove(key);
          }
        });
    String type = switch (category) {
      case RESUME -> "RESUME";
      case PORTFOLIO -> "PORTFOLIO";
      case PHOTO, CAREER_STATEMENT, COVER_LETTER -> "OTHER";
      default -> "PROOF";
    };
    var now = Timestamp.from(clock.instant());
    jdbc.update(
        """
        INSERT INTO attachment_file (id,member_id,file_type,display_name,storage_key,mime_type,size_bytes,content_hash,created_at,updated_at,revision,upload_status)
        VALUES (?,?,?,?,?,?,?,?,?,?,0,'READY')
        """,
        id,
        owner,
        type,
        upload.name(),
        key,
        upload.mimeType(),
        upload.bytes().length,
        upload.hash(),
        now,
        now);
  }

  private void lockOwner(long owner) {
    if (jdbc.queryForList(
            "SELECT id FROM app_member WHERE id=? AND status='ACTIVE' AND deleted_at IS NULL FOR"
                + " UPDATE",
            Long.class,
            owner)
        .isEmpty()) throw notFound();
  }

  private void checkQuota(long owner, long added) {
    Long used =
        jdbc.queryForObject(
            "SELECT COALESCE(SUM(size_bytes),0) FROM attachment_file WHERE member_id=? AND"
                + " upload_status <> 'PURGED'",
            Long.class,
            owner);
    if (used + added > quota)
      throw new MaterialException(
          HttpStatus.CONFLICT, "STORAGE_QUOTA_EXCEEDED", "파일 보관 한도를 초과했습니다. 불필요한 자료를 정리해 주세요.");
  }

  private void clearPrimary(long owner) {
    clearPrimary(owner, "");
  }

  private void clearPrimary(long owner, String except) {
    jdbc.update(
        "UPDATE career_material SET is_primary=FALSE,revision=revision+1,updated_at=? WHERE"
            + " member_id=? AND is_primary=TRUE AND id<>?",
        Timestamp.from(clock.instant()),
        owner,
        except);
  }

  private boolean matches(MaterialView view, MaterialInput input) {
    return view.category() == input.category()
        && view.title().equals(input.title().trim())
        && Objects.equals(view.issuer(), optional(input.issuer()))
        && Objects.equals(view.occurredOn(), input.occurredOn())
        && Objects.equals(view.expiresOn(), input.expiresOn())
        && Objects.equals(view.credentialNumber(), optional(input.credentialNumber()))
        && Objects.equals(view.description(), optional(input.description()))
        && Objects.equals(view.linkUrl(), optional(input.linkUrl()))
        && view.isPrimary() == input.isPrimary();
  }

  private boolean matches(MaterialView.FileView file, MaterialStorage.Upload upload) {
    return file.sha256().equals(upload.hash())
        && file.name().equals(upload.name())
        && file.mimeType().equals(upload.mimeType());
  }

  private static String optional(String value) {
    return value == null || value.isBlank() ? null : value.trim();
  }

  private static Instant instant(ResultSet rs, String name) throws SQLException {
    var value = rs.getTimestamp(name);
    return value == null ? null : value.toInstant();
  }

  static MaterialException notFound() {
    return new MaterialException(HttpStatus.NOT_FOUND, "MATERIAL_NOT_FOUND", "이력 자료를 찾을 수 없습니다.");
  }

  static MaterialException conflict() {
    return new MaterialException(
        HttpStatus.CONFLICT,
        "MATERIAL_REVISION_CONFLICT",
        "다른 변경이 있습니다. 최신 자료를 불러와 비교한 뒤 다시 저장해 주세요.");
  }
}
