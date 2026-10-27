package com.jobis.api.favorite;

import static org.springframework.http.HttpStatus.*;

import com.jobis.api.posting.PostingCatalog;
import com.jobis.api.posting.PostingCatalogUnavailableException;
import com.jobis.api.posting.PostingSummary;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
public class FavoriteService {
  private final JdbcTemplate jdbc;
  private final PostingCatalog catalog;
  private final Clock clock;
  private final TransactionTemplate transactions;

  public FavoriteService(
      JdbcTemplate jdbc,
      PostingCatalog catalog,
      Clock clock,
      PlatformTransactionManager transactionManager) {
    this.jdbc = jdbc;
    this.catalog = catalog;
    this.clock = clock;
    this.transactions = new TransactionTemplate(transactionManager);
  }

  public List<FavoriteView> list(long memberId) {
    var stored = stored(memberId);
    if (stored.isEmpty()) return stored;
    Map<String, PostingSummary> postings;
    try {
      postings = catalog.all();
    } catch (PostingCatalogUnavailableException error) {
      return stored.stream().map(v -> view(v, null, "UNAVAILABLE")).toList();
    }
    return stored.stream()
        .map(
            v -> {
              var posting = postings.get(v.postingId());
              return view(v, posting, posting == null ? "DELETED" : "AVAILABLE");
            })
        .toList();
  }

  public FavoriteView put(long memberId, String postingId) {
    validate(postingId);
    var posting = catalog.all().get(postingId);
    if (posting == null) throw new ResponseStatusException(NOT_FOUND, "공고를 찾을 수 없습니다.");
    // 공고 서버 통신은 회원 잠금을 잡기 전에 끝낸다. 별칭/대표 ID 동시 등록은 같은 회원 잠금으로 직렬화한다.
    return transactions.execute(
        transaction -> {
          lockMember(memberId);
          var existing =
              stored(memberId).stream()
                  .filter(v -> posting.aliases().contains(v.postingId()))
                  .findFirst();
          if (existing.isPresent()) {
            var saved = existing.get();
            jdbc.update(
                """
                UPDATE job_posting_bookmark SET company_name=?, title=?, deadline_at=?
                WHERE member_id=? AND posting_id=?
                """,
                posting.companyName(),
                posting.title(),
                timestamp(posting.deadlineAt()),
                memberId,
                saved.postingId());
            return view(saved, posting, "AVAILABLE");
          }
          // PK 충돌을 같은 한 문장에서 처리해 동시 재요청에도 한 행만 남긴다.
          jdbc.update(
              """
              INSERT INTO job_posting_bookmark
                (member_id, posting_id, company_name, title, deadline_at, created_at)
              VALUES (?, ?, ?, ?, ?, ?)
              ON DUPLICATE KEY UPDATE company_name=VALUES(company_name), title=VALUES(title),
                deadline_at=VALUES(deadline_at)
              """,
              memberId,
              posting.id(),
              posting.companyName(),
              posting.title(),
              timestamp(posting.deadlineAt()),
              Timestamp.from(clock.instant()));
          return stored(memberId).stream()
              .filter(v -> v.postingId().equals(posting.id()))
              .map(v -> view(v, posting, "AVAILABLE"))
              .findFirst()
              .orElseThrow(
                  () -> new ResponseStatusException(CONFLICT, "즐겨찾기가 변경되었습니다. 다시 조회해 주세요."));
        });
  }

  public void delete(long memberId, String postingId) {
    validate(postingId);
    List<String> aliases;
    try {
      var posting = catalog.all().get(postingId);
      aliases = posting == null ? List.of(postingId) : posting.aliases();
    } catch (PostingCatalogUnavailableException unavailable) {
      // 공고 서버 장애 중에는 응답에 보존된 실제 저장 ID로 해제한다.
      aliases = List.of(postingId);
    }
    List<String> targets = aliases;
    transactions.executeWithoutResult(
        transaction -> {
          lockMember(memberId);
          var args = new ArrayList<Object>();
          args.add(memberId);
          args.addAll(targets);
          String markers = String.join(",", Collections.nCopies(targets.size(), "?"));
          jdbc.update(
              "DELETE FROM job_posting_bookmark WHERE member_id=? AND posting_id IN ("
                  + markers
                  + ")",
              args.toArray());
        });
  }

  private void lockMember(long memberId) {
    var owner =
        jdbc.queryForList(
            "SELECT id FROM app_member WHERE id=? AND status='ACTIVE' AND deleted_at IS NULL FOR"
                + " UPDATE",
            Long.class,
            memberId);
    if (owner.isEmpty()) throw new ResponseStatusException(UNAUTHORIZED, "회원 상태를 다시 확인해 주세요.");
  }

  private List<FavoriteView> stored(long memberId) {
    return jdbc.query(
        """
        SELECT posting_id,title,company_name,deadline_at,created_at FROM job_posting_bookmark
        WHERE member_id=? ORDER BY created_at DESC,posting_id
        """,
        (rs, n) ->
            new FavoriteView(
                rs.getString("posting_id"),
                rs.getString("title"),
                rs.getString("company_name"),
                rs.getTimestamp("deadline_at") == null
                    ? null
                    : rs.getTimestamp("deadline_at").toInstant(),
                rs.getTimestamp("created_at").toInstant(),
                "AVAILABLE"),
        memberId);
  }

  private static FavoriteView view(
      FavoriteView saved, PostingSummary current, String availability) {
    return new FavoriteView(
        saved.postingId(),
        current == null ? saved.title() : current.title(),
        current == null ? saved.companyName() : current.companyName(),
        current == null ? saved.deadlineAt() : current.deadlineAt(),
        saved.createdAt(),
        availability,
        current == null ? List.of(saved.postingId()) : current.aliases());
  }

  private static Timestamp timestamp(java.time.Instant instant) {
    return instant == null ? null : Timestamp.from(instant);
  }

  private static void validate(String id) {
    if (!PostingCatalog.validId(id))
      throw new ResponseStatusException(BAD_REQUEST, "공고 ID를 확인해 주세요.");
  }
}
