package com.jobis.api.admin.member;

import com.jobis.api.admin.AdminException;
import com.jobis.api.admin.member.AdminMemberDetail.InquirySummary;
import com.jobis.api.admin.member.AdminMemberDetail.ReceivedReport;
import com.jobis.api.admin.member.AdminMemberDetail.Sanction;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.inquiry.InquiryRepository;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 회원 상세: 기본 정보·제재 이력·받은 신고·문의 목록 (WF-ADM-08, ADR-0087). */
@Service
public class AdminMemberDetailService {

  static final int LIMIT = 50;

  private final MemberRepository memberRepository;
  private final MemberSanctionRepository sanctionRepository;
  private final InquiryRepository inquiryRepository;
  private final JdbcTemplate jdbc;

  public AdminMemberDetailService(
      MemberRepository memberRepository,
      MemberSanctionRepository sanctionRepository,
      InquiryRepository inquiryRepository,
      JdbcTemplate jdbc) {
    this.memberRepository = memberRepository;
    this.sanctionRepository = sanctionRepository;
    this.inquiryRepository = inquiryRepository;
    this.jdbc = jdbc;
  }

  @Transactional(readOnly = true)
  public AdminMemberDetail detail(Long memberId) {
    Member member =
        memberRepository
            .findById(memberId)
            .orElseThrow(
                () ->
                    new AdminException(
                        HttpStatus.NOT_FOUND, "MEMBER_NOT_FOUND", "회원을 찾을 수 없습니다."));
    return new AdminMemberDetail(
        AdminMemberView.from(member),
        sanctions(memberId),
        receivedReports(memberId),
        inquiries(memberId));
  }

  private List<Sanction> sanctions(Long memberId) {
    List<MemberSanction> history =
        sanctionRepository.findHistory(memberId, PageRequest.of(0, LIMIT));
    Set<Long> adminIds = new HashSet<>();
    history.forEach(
        sanction ->
            Stream.of(sanction.getCreatedBy(), sanction.getReleasedBy())
                .filter(Objects::nonNull)
                .forEach(adminIds::add));
    Map<Long, String> nicknames =
        memberRepository.findAllById(adminIds).stream()
            .collect(Collectors.toMap(Member::getId, Member::getNickname, (a, b) -> a));
    Function<Long, String> nickname = id -> id == null ? null : nicknames.get(id);
    return history.stream()
        .map(
            sanction ->
                new Sanction(
                    sanction.getId(),
                    sanction.getType(),
                    sanction.getReason(),
                    sanction.getStartedAt(),
                    sanction.getEndsAt(),
                    nickname.apply(sanction.getCreatedBy()),
                    sanction.getReleasedAt(),
                    nickname.apply(sanction.getReleasedBy()),
                    sanction.getReleaseReason()))
        .toList();
  }

  /** 회원 직접 신고와 이 회원이 쓴 글·댓글 신고. 신고한 사람과 신고된 글 본문은 읽지 않는다. */
  private List<ReceivedReport> receivedReports(Long memberId) {
    return jdbc.query(
        """
        SELECT r.id, r.target_type, r.target_id, r.reason, r.status, r.created_at
        FROM content_report r
        WHERE (r.target_type = 'MEMBER' AND r.target_id = ?)
           OR (r.target_type = 'POST'
               AND r.target_id IN (SELECT p.id FROM community_post p WHERE p.member_id = ?))
           OR (r.target_type = 'COMMENT'
               AND r.target_id IN (SELECT c.id FROM community_comment c WHERE c.member_id = ?))
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT ?
        """,
        (rs, row) ->
            new ReceivedReport(
                rs.getLong("id"),
                rs.getString("target_type"),
                rs.getLong("target_id"),
                rs.getString("reason"),
                rs.getString("status"),
                rs.getTimestamp("created_at").toInstant()),
        memberId,
        memberId,
        memberId,
        LIMIT);
  }

  private List<InquirySummary> inquiries(Long memberId) {
    return inquiryRepository
        .findByMemberIdOrderByIdDesc(memberId, PageRequest.of(0, LIMIT))
        .map(
            inquiry ->
                new InquirySummary(
                    inquiry.getId(),
                    inquiry.getInquiryNo(),
                    inquiry.getType().name(),
                    inquiry.getStatus().name(),
                    inquiry.getCreatedAt()))
        .getContent();
  }
}
