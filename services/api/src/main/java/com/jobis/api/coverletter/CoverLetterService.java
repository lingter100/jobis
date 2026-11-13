package com.jobis.api.coverletter;

import com.jobis.api.common.privacy.PersonalDataCipher;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Service
@Transactional
public class CoverLetterService {
  private final JdbcTemplate jdbc;
  private final ObjectMapper json;
  private final Clock clock;
  // 문항·답변(items)은 DB에 암호문으로만 둔다. 쓸 때 잠그고 읽을 때 푼다 (ADR-0161)
  private final PersonalDataCipher cipher;

  public CoverLetterService(JdbcTemplate jdbc, ObjectMapper json, Clock clock, PersonalDataCipher cipher) {
    this.jdbc = jdbc;
    this.json = json;
    this.clock = clock;
    this.cipher = cipher;
  }

  public static final class Failure extends RuntimeException {
    final int status;
    final String code;
    Failure(int status, String code, String message) {
      super(message);
      this.status = status;
      this.code = code;
    }
    public int status() { return status; }
    public String code() { return code; }
  }

  private static Failure missing() {
    return new Failure(404, "COVER_LETTER_NOT_FOUND", "자기소개서를 찾을 수 없습니다.");
  }

  static Failure conflict() {
    return new Failure(409, "COVER_LETTER_REVISION_CONFLICT", "다른 창에서 변경됐습니다. 작성 중인 내용을 보관하고 최신 저장본을 확인해 주세요.");
  }

  private void owner(long owner, boolean lock) {
    if (jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE'" + (lock ? " FOR UPDATE" : ""), owner).isEmpty())
      throw new Failure(401, "AUTHENTICATION_REQUIRED", "다시 로그인해 주세요.");
  }

  private void expectedOwner(long owner, String expected) {
    if (!String.valueOf(owner).equals(expected))
      throw new Failure(409, "ACCOUNT_CHANGED", "로그인 계정이 변경됐습니다. 새로고침 후 다시 확인해 주세요.");
  }

  private CoverLetterView map(ResultSet r, int index) throws SQLException {
    return new CoverLetterView(r.getString("id"), String.valueOf(r.getLong("member_id")), r.getLong("revision"),
        r.getString("title"), r.getString("posting_ref"), r.getString("position_ref"),
        json.readValue(cipher.decrypt(r.getString("items_enc")), new TypeReference<List<CoverLetterInput.Item>>() {}),
        r.getTimestamp("created_at").toInstant(), r.getTimestamp("updated_at").toInstant());
  }

  @Transactional(readOnly = true)
  public List<CoverLetterView.Summary> list(long owner) {
    owner(owner, false);
    return jdbc.query("SELECT id,member_id,revision,title,posting_ref,position_ref,item_count,created_at,updated_at FROM cover_letter WHERE member_id=? AND deleted_at IS NULL ORDER BY updated_at DESC,id",
        (r,n) -> new CoverLetterView.Summary(r.getString("id"), String.valueOf(r.getLong("member_id")), r.getLong("revision"), r.getString("title"), r.getString("posting_ref"), r.getString("position_ref"), r.getInt("item_count"), r.getTimestamp("created_at").toInstant(), r.getTimestamp("updated_at").toInstant()), owner);
  }

  @Transactional(readOnly = true)
  public CoverLetterView get(long owner, UUID id) {
    owner(owner, false);
    return own(owner, id);
  }

  private CoverLetterView own(long owner, UUID id) {
    var rows = jdbc.query("SELECT * FROM cover_letter WHERE id=? AND member_id=? AND deleted_at IS NULL", this::map, id.toString(), owner);
    if (rows.isEmpty()) throw missing();
    return rows.getFirst();
  }

  private void validate(long owner, CoverLetterInput input) {
    expectedOwner(owner, input.expectedOwnerId());
    if (input.items().stream().map(CoverLetterInput.Item::id).distinct().count() != input.items().size()
        || input.items().stream().mapToLong(i -> (long)i.question().length() + i.answer().length()).sum() > 250000
        || input.positionId() != null && !input.positionId().isBlank() && (input.jobPostingId() == null || input.jobPostingId().isBlank()))
      throw new Failure(400, "INVALID_REQUEST", "문항 ID, 공고·직무 참조 또는 전체 분량을 확인해 주세요.");
  }

  private boolean same(CoverLetterView saved, CoverLetterInput input) {
    return saved.title().equals(input.title()) && Objects.equals(saved.jobPostingId(), input.jobPostingId())
        && Objects.equals(saved.positionId(), input.positionId()) && saved.items().equals(input.items());
  }

  public CoverLetterView create(long owner, CoverLetterInput input) {
    validate(owner, input);
    owner(owner, true);
    if (input.revision() != 0) throw conflict();
    var existing = jdbc.queryForList("SELECT member_id,deleted_at FROM cover_letter WHERE id=?", input.id().toString());
    if (!existing.isEmpty()) {
      // 같은 생성 요청의 응답만 유실됐을 때도 중복 문서를 만들지 않는다.
      var saved = own(owner, input.id());
      if (saved.revision() != 0 || !same(saved, input)) throw conflict();
      return saved;
    }
    if (jdbc.queryForObject("SELECT COUNT(*) FROM cover_letter WHERE member_id=? AND deleted_at IS NULL", Integer.class, owner) >= 200)
      throw new Failure(409, "COVER_LETTER_LIMIT", "자기소개서는 200개까지 보관할 수 있습니다.");
    var now = Timestamp.from(clock.instant());
    jdbc.update("INSERT INTO cover_letter(id,member_id,title,posting_ref,position_ref,items_enc,item_count,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,0,?,?)",
        input.id().toString(), owner, input.title(), input.jobPostingId(), input.positionId(), cipher.encrypt(json.writeValueAsString(input.items())), input.items().size(), now, now);
    return own(owner, input.id());
  }

  public CoverLetterView update(long owner, UUID id, CoverLetterInput input) {
    validate(owner, input);
    if (!id.equals(input.id())) throw new Failure(400, "INVALID_REQUEST", "문서 ID가 일치하지 않습니다.");
    owner(owner, true);
    var before = own(owner, id);
    if (before.revision() != input.revision()) throw conflict();
    if (same(before, input)) return before;
    jdbc.update("UPDATE cover_letter SET title=?,posting_ref=?,position_ref=?,items_enc=?,item_count=?,revision=revision+1,updated_at=? WHERE id=? AND member_id=?",
        input.title(), input.jobPostingId(), input.positionId(), cipher.encrypt(json.writeValueAsString(input.items())), input.items().size(), Timestamp.from(clock.instant()), id.toString(), owner);
    return own(owner, id);
  }

  public void delete(long owner, UUID id, long revision, String expectedOwnerId) {
    expectedOwner(owner, expectedOwnerId);
    owner(owner, true);
    if (own(owner, id).revision() != revision) throw conflict();
    var now = Timestamp.from(clock.instant());
    // 삭제된 ID를 재사용하지 못하도록 표지만 남기고 자소서 원문은 즉시 지운다.
    jdbc.update("UPDATE cover_letter SET title='',posting_ref=NULL,position_ref=NULL,items_enc=?,item_count=0,deleted_at=?,updated_at=?,revision=revision+1 WHERE id=? AND member_id=?", cipher.encrypt("[]"), now, now, id.toString(), owner);
  }
}
