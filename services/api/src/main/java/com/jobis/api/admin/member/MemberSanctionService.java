package com.jobis.api.admin.member;

import com.jobis.api.admin.AdminException;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.repository.MemberRepository;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 회원 제재의 상태 전이 (ADR-0087). 회원 관리·신고 관리의 제재, 관리자 해제, 기간 만료 자동 해제, 로그인 때의 만료 확인이 모두 이 서비스를
 * 거친다. 감사 로그는 관리자 행위를 처리하는 쪽(AdminMemberService)이 남긴다.
 */
@Service
public class MemberSanctionService {

  static final String RELEASE_EXPIRED = "기간 만료";
  static final String RELEASE_REPLACED = "새 정지로 대체";

  private final MemberSanctionRepository sanctionRepository;
  private final MemberRepository memberRepository;

  public MemberSanctionService(
      MemberSanctionRepository sanctionRepository, MemberRepository memberRepository) {
    this.sanctionRepository = sanctionRepository;
    this.memberRepository = memberRepository;
  }

  /**
   * 제재를 기록하고, 정지면 회원 상태를 바꾼다. 경고는 기록만 남긴다. 이미 정지된 회원을 다시 정지하면 기존 정지를 "새 정지로 대체"로 해제하고
   * 새 기간을 지금부터 다시 센다. 영구 정지 중에는 다른 정지로 바꿀 수 없다(해제 후 다시 정지).
   *
   * @return 대체한 기존 정지. 없으면 null
   */
  @Transactional
  public MemberSanction apply(
      Long adminId, Member member, MemberSanctionType type, String reason, Instant now) {
    if (member.getStatus() == MemberStatus.WITHDRAWN || member.getDeletedAt() != null) {
      throw new AdminException(HttpStatus.CONFLICT, "MEMBER_NOT_ACTIVE", "탈퇴한 회원입니다.");
    }
    MemberSanction replaced = null;
    if (type.isSuspension() && member.getStatus() == MemberStatus.SUSPENDED) {
      if (member.getSuspendedUntil() == null) {
        throw new AdminException(
            HttpStatus.CONFLICT,
            "MEMBER_PERMANENTLY_SUSPENDED",
            "영구 정지된 회원입니다. 정지를 해제한 뒤 다시 제재해 주세요.");
      }
      for (MemberSanction active : sanctionRepository.findActiveSuspensions(member.getId())) {
        active.release(now, null, RELEASE_REPLACED);
        replaced = active;
      }
    }
    MemberSanction sanction =
        sanctionRepository.save(new MemberSanction(member.getId(), type, reason, adminId, now));
    if (type.isSuspension()) {
      member.suspend(reason, sanction.getEndsAt(), now);
      memberRepository.save(member);
    }
    return replaced;
  }

  /** 관리자가 정지를 해제한다. 해제할 기록이 없으면(표 도입 전 데이터 누락) 회원 상태만 되돌린다. */
  @Transactional
  public void releaseByAdmin(Long adminId, Member member, String reason, Instant now) {
    for (MemberSanction active : sanctionRepository.findActiveSuspensions(member.getId())) {
      active.release(now, adminId, reason);
    }
    member.unsuspend(now);
    memberRepository.save(member);
  }

  /** 종료 시각이 지난 기간 정지를 모두 해제한다. 시스템 동작이라 해제자는 비운다. */
  @Transactional
  public int releaseExpired(Instant now) {
    List<MemberSanction> expired = sanctionRepository.findExpired(now);
    for (MemberSanction sanction : expired) {
      sanction.release(now, null, RELEASE_EXPIRED);
      memberRepository
          .findById(sanction.getMemberId())
          .filter(member -> isExpiredSuspension(member, now))
          .ifPresent(
              member -> {
                member.unsuspend(now);
                memberRepository.save(member);
              });
    }
    return expired.size();
  }

  /**
   * 로그인할 때 정지 기간이 이미 지났으면 바로 해제한다. 자동 해제 작업 주기 사이에 기간이 끝난 회원이 기다리지 않게 한다.
   *
   * @return 해제했으면 true
   */
  @Transactional
  public boolean releaseIfExpired(Member member, Instant now) {
    if (!isExpiredSuspension(member, now)) {
      return false;
    }
    for (MemberSanction active : sanctionRepository.findActiveSuspensions(member.getId())) {
      active.release(now, null, RELEASE_EXPIRED);
    }
    member.unsuspend(now);
    memberRepository.save(member);
    return true;
  }

  private static boolean isExpiredSuspension(Member member, Instant now) {
    return member.getStatus() == MemberStatus.SUSPENDED
        && !member.isAdmin()
        && member.getSuspendedUntil() != null
        && !member.getSuspendedUntil().isAfter(now);
  }
}
