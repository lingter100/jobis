package com.jobis.api.auth.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.web.AccountWithdrawalRequest;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class AccountWithdrawalService {

  private static final String CONFIRMATION = "회원 탈퇴";

  private final AuthService authService;
  private final MemberRepository memberRepository;
  private final AccountFileDeletionService fileDeletionService;
  private final JdbcTemplate jdbc;
  private final Clock clock;
  private final TransactionTemplate transaction;

  public AccountWithdrawalService(
      AuthService authService,
      MemberRepository memberRepository,
      AccountFileDeletionService fileDeletionService,
      JdbcTemplate jdbc,
      Clock clock,
      PlatformTransactionManager transactionManager) {
    this.authService = authService;
    this.memberRepository = memberRepository;
    this.fileDeletionService = fileDeletionService;
    this.jdbc = jdbc;
    this.clock = clock;
    this.transaction = new TransactionTemplate(transactionManager);
  }

  public void withdraw(Long memberId, AccountWithdrawalRequest request) {
    // 관리자 계정은 탈퇴하지 않는다. 마지막 관리자가 탈퇴해 관리자가 없어지는 것을 막는다 (ADR-0086).
    if (memberRepository.findById(memberId).map(Member::isAdmin).orElse(false)) {
      throw AuthException.adminAccountFeatureNotAllowed();
    }
    if (!CONFIRMATION.equals(request.confirmation().trim())) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "WITHDRAWAL_CONFIRMATION_MISMATCH",
          "탈퇴 확인 문구를 정확히 입력해 주세요.");
    }
    authService.reauthenticateForWithdrawal(
        memberId, request.password(), request.googleCredential());
    transaction.executeWithoutResult(status -> deletePersonalData(memberId));
    fileDeletionService.deletePendingForMember(memberId);
  }

  private void deletePersonalData(Long memberId) {
    Member member =
        memberRepository
            .findByIdForUpdate(memberId)
            .filter(found -> found.getStatus() == MemberStatus.ACTIVE)
            .filter(found -> found.getDeletedAt() == null)
            .orElseThrow(
                () ->
                    new AuthException(
                        HttpStatus.CONFLICT,
                        "ACCOUNT_ALREADY_WITHDRAWN",
                        "이미 탈퇴했거나 사용할 수 없는 계정입니다."));
    SchemaSnapshot schema = schema();
    AccountWithdrawalDataPolicy.verify(schema.memberReferences());
    Set<String> tables = schema.tables();
    Instant now = clock.instant();

    queueFiles(memberId, now, tables);
    deletePcData(memberId, tables);
    deleteFormData(memberId, tables);
    deleteCareerData(memberId, tables);
    deleteInteractions(memberId, tables);

    delete(tables, "member_email_verification", "DELETE FROM member_email_verification WHERE member_id=?", memberId);
    delete(tables, "member_password_reset", "DELETE FROM member_password_reset WHERE member_id=?", memberId);
    delete(tables, "member_session", "DELETE FROM member_session WHERE member_id=?", memberId);
    delete(tables, "member_oauth_identity", "DELETE FROM member_oauth_identity WHERE member_id=?", memberId);
    delete(tables, "member_credential", "DELETE FROM member_credential WHERE member_id=?", memberId);
    deletePolicyOwnedRows(memberId, schema.memberReferences());

    member.withdraw(now);
    memberRepository.saveAndFlush(member);
  }

  private void queueFiles(Long memberId, Instant now, Set<String> tables) {
    if (!tables.contains("attachment_file") || !tables.contains("account_file_deletion")) return;
    List<Map<String, Object>> files =
        jdbc.queryForList("SELECT storage_key FROM attachment_file WHERE member_id=?", memberId);
    for (Map<String, Object> file : files) {
      String key = (String) file.get("storage_key");
      Integer exists =
          jdbc.queryForObject(
              "SELECT COUNT(*) FROM account_file_deletion WHERE storage_key=?", Integer.class, key);
      if (exists != null && exists == 0) {
        jdbc.update(
            "INSERT INTO account_file_deletion(member_id,storage_key,attempts,created_at) "
                + "VALUES(?,?,0,?)",
            memberId,
            key,
            Timestamp.from(now));
      }
    }
  }

  private void deletePcData(Long memberId, Set<String> tables) {
    if (tables.containsAll(Set.of("pc_question_job", "pc_question_device"))) {
      jdbc.update(
          "DELETE FROM pc_question_job WHERE device_id IN "
              + "(SELECT device_id FROM pc_question_device WHERE member_id=?)",
          memberId);
    }
    if (tables.containsAll(
        Set.of("pc_question_job", "local_question_request", "form_workspace"))) {
      jdbc.update(
          "DELETE FROM pc_question_job WHERE request_id IN "
              + "(SELECT request_id FROM local_question_request WHERE application_id IN "
              + "(SELECT application_id FROM form_workspace WHERE member_id=?))",
          memberId);
    }
    delete(tables, "pc_question_device", "DELETE FROM pc_question_device WHERE member_id=?", memberId);
  }

  private void deleteFormData(Long memberId, Set<String> tables) {
    if (tables.containsAll(Set.of("local_question_request", "form_workspace"))) {
      jdbc.update(
          "DELETE FROM local_question_request WHERE application_id IN "
              + "(SELECT application_id FROM form_workspace WHERE member_id=?)",
          memberId);
    }
    if (tables.containsAll(Set.of("private_form_observation", "form_workspace"))) {
      jdbc.update(
          "DELETE FROM private_form_observation WHERE application_id IN "
              + "(SELECT application_id FROM form_workspace WHERE member_id=?)",
          memberId);
    }
    delete(tables, "form_workspace", "DELETE FROM form_workspace WHERE member_id=?", memberId);
    delete(
        tables,
        "application_form_check_request",
        "DELETE FROM application_form_check_request WHERE member_id=?",
        memberId);
  }

  private void deleteCareerData(Long memberId, Set<String> tables) {
    if (tables.containsAll(Set.of("career_material_file", "career_material"))) {
      jdbc.update(
          "DELETE FROM career_material_file WHERE material_id IN "
              + "(SELECT id FROM career_material WHERE member_id=?)",
          memberId);
    }
    delete(tables, "career_material", "DELETE FROM career_material WHERE member_id=?", memberId);
    delete(tables, "experience_skill", "DELETE FROM experience_skill WHERE member_id=?", memberId);
    delete(tables, "experience", "DELETE FROM experience WHERE member_id=?", memberId);
    delete(tables, "attachment_file", "DELETE FROM attachment_file WHERE member_id=?", memberId);
  }

  private void deleteInteractions(Long memberId, Set<String> tables) {
    if (tables.containsAll(Set.of("community_post", "community_post_like"))) {
      jdbc.update(
          "UPDATE community_post SET like_count=CASE WHEN like_count>0 THEN like_count-1 ELSE 0 END "
              + "WHERE id IN (SELECT post_id FROM community_post_like WHERE member_id=?)",
          memberId);
    }
    delete(tables, "community_post_like", "DELETE FROM community_post_like WHERE member_id=?", memberId);
    delete(tables, "community_poll_vote", "DELETE FROM community_poll_vote WHERE member_id=?", memberId);
    if (tables.contains("community_member_block")) {
      jdbc.update(
          "DELETE FROM community_member_block WHERE blocker_id=? OR blocked_id=?",
          memberId,
          memberId);
    }
    delete(tables, "notification", "DELETE FROM notification WHERE member_id=?", memberId);
    delete(tables, "job_posting_bookmark", "DELETE FROM job_posting_bookmark WHERE member_id=?", memberId);
  }

  private void delete(Set<String> tables, String table, String sql, Long memberId) {
    if (tables.contains(table)) jdbc.update(sql, memberId);
  }

  private void deletePolicyOwnedRows(
      Long memberId, Set<AccountWithdrawalDataPolicy.MemberReference> actualReferences) {
    for (AccountWithdrawalDataPolicy.MemberReference reference :
        AccountWithdrawalDataPolicy.deletionReferences()) {
      if (actualReferences.contains(reference)) {
        jdbc.update(
            "DELETE FROM " + reference.table() + " WHERE " + reference.column() + "=?",
            memberId);
      }
    }
  }

  private SchemaSnapshot schema() {
    SchemaSnapshot result =
        jdbc.execute(
            (ConnectionCallback<SchemaSnapshot>)
                connection -> {
                  Set<String> names = new HashSet<>();
                  List<String> databaseNames = new ArrayList<>();
                  try (var rows =
                      connection
                          .getMetaData()
                          .getTables(connection.getCatalog(), null, "%", new String[] {"TABLE"})) {
                    while (rows.next()) {
                      String table = rows.getString("TABLE_NAME");
                      databaseNames.add(table);
                      names.add(table.toLowerCase(Locale.ROOT));
                    }
                  }
                  Set<AccountWithdrawalDataPolicy.MemberReference> references = new HashSet<>();
                  for (String table : databaseNames) {
                    try (var keys =
                        connection
                            .getMetaData()
                            .getImportedKeys(connection.getCatalog(), null, table)) {
                      while (keys.next()) {
                        if ("app_member".equalsIgnoreCase(keys.getString("PKTABLE_NAME"))) {
                          references.add(
                              new AccountWithdrawalDataPolicy.MemberReference(
                                  keys.getString("FKTABLE_NAME"), keys.getString("FKCOLUMN_NAME")));
                        }
                      }
                    }
                  }
                  return new SchemaSnapshot(names, references);
                });
    return result == null ? new SchemaSnapshot(Set.of(), Set.of()) : result;
  }

  private record SchemaSnapshot(
      Set<String> tables,
      Set<AccountWithdrawalDataPolicy.MemberReference> memberReferences) {}
}
