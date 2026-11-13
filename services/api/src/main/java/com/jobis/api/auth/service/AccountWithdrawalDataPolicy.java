package com.jobis.api.auth.service;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** app_member를 직접 참조하는 테이블은 탈퇴 시 삭제 또는 보존 근거를 반드시 명시한다. */
final class AccountWithdrawalDataPolicy {

  enum Handling {
    DELETE_WITH_ACCOUNT,
    PRESERVE_PSEUDONYMOUS_OR_RETENTION
  }

  record MemberReference(String table, String column) {
    MemberReference {
      table = table.toLowerCase(Locale.ROOT);
      column = column.toLowerCase(Locale.ROOT);
    }
  }

  private static final List<Rule> RULES =
      List.of(
          deleted("member_credential", "member_id"),
          deleted("member_session", "member_id"),
          deleted("member_oauth_identity", "member_id"),
          deleted("member_email_verification", "member_id"),
          deleted("member_password_reset", "member_id"),
          deleted("attachment_file", "member_id"),
          deleted("experience", "member_id"),
          deleted("experience_skill", "member_id"),
          deleted("cover_letter", "member_id"),
          deleted("application_profile", "member_id"),
          deleted("career_interest", "member_id"),
          deleted("interest_job_category", "member_id"),
          deleted("interest_company", "member_id"),
          deleted("automation_action_program", "member_id"),
          deleted("automation_input_job", "member_id"),
          deleted("automation_draft_preparation", "member_id"),
          deleted("automation_input_approval", "member_id"),
          deleted("automation_input_observation", "member_id"),
          deleted("career_material", "member_id"),
          deleted("application_form_check_request", "member_id"),
          deleted("form_workspace", "member_id"),
          deleted("pc_question_device", "member_id"),
          deleted("job_posting_bookmark", "member_id"),
          deleted("notification", "member_id"),
          deleted("community_post_like", "member_id"),
          deleted("community_poll_vote", "member_id"),
          deleted("community_post_view", "member_id"),
          deleted("community_member_block", "blocker_id"),
          deleted("community_member_block", "blocked_id"),
          // 멤버십 이용 기간과 AI 사용량은 계정과 함께 지운다 (ADR-0149).
          deleted("member_membership", "member_id"),
          deleted("ai_usage", "member_id"),
          preserved("community_post", "member_id"),
          preserved("community_comment", "member_id"),
          preserved("community_topic", "created_by"),
          preserved("content_report", "reporter_id"),
          preserved("content_report", "handled_by"),
          preserved("inquiry", "member_id"),
          preserved("inquiry_message", "author_member_id"),
          preserved("admin_audit_log", "actor_member_id"),
          // 관리자 계정은 탈퇴 대상이 아니다. 해지 후에도 감사 로그 식별용으로 남긴다 (ADR-0090).
          preserved("admin_profile", "member_id"),
          // 제재 이력은 운영 기록으로 남긴다. 신고 처리 기록과 같다 (ADR-0087).
          preserved("member_sanction", "member_id"),
          preserved("member_sanction", "created_by"),
          preserved("member_sanction", "released_by"),
          // 개인정보 조회 기록은 법정 보관 기간(2년) 동안 남긴다 (ADR-0088).
          preserved("admin_privacy_access_log", "admin_member_id"),
          preserved("notice", "created_by"),
          preserved("faq", "created_by"),
          // 이용권 주문(결제 기록)은 운영 기록으로 남긴다 (ADR-0149).
          preserved("membership_order", "member_id"));
  private static final Map<MemberReference, Handling> REFERENCES = referencesByKey();

  private AccountWithdrawalDataPolicy() {}

  static Set<MemberReference> references() {
    return REFERENCES.keySet();
  }

  static Handling handling(MemberReference reference) {
    return REFERENCES.get(reference);
  }

  static List<MemberReference> deletionReferences() {
    return RULES.stream()
        .filter(rule -> rule.handling() == Handling.DELETE_WITH_ACCOUNT)
        .map(Rule::reference)
        .toList();
  }

  static void verify(Set<MemberReference> actualReferences) {
    Set<MemberReference> unknown = new LinkedHashSet<>(actualReferences);
    unknown.removeAll(REFERENCES.keySet());
    if (!unknown.isEmpty()) {
      throw new IllegalStateException("ACCOUNT_WITHDRAWAL_POLICY_INCOMPLETE: " + unknown);
    }
  }

  private static Map<MemberReference, Handling> referencesByKey() {
    Map<MemberReference, Handling> result = new LinkedHashMap<>();
    for (Rule rule : RULES) result.put(rule.reference(), rule.handling());
    return Map.copyOf(result);
  }

  private static Rule deleted(String table, String column) {
    return new Rule(new MemberReference(table, column), Handling.DELETE_WITH_ACCOUNT);
  }

  private static Rule preserved(String table, String column) {
    return new Rule(
        new MemberReference(table, column), Handling.PRESERVE_PSEUDONYMOUS_OR_RETENTION);
  }

  private record Rule(MemberReference reference, Handling handling) {}
}
