package com.jobis.api.admin.me;

import com.jobis.api.admin.AdminException;
import com.jobis.api.admin.account.AdminAccountService;
import com.jobis.api.admin.account.AdminProfile;
import com.jobis.api.admin.me.AdminMeViews.AdminLogin;
import com.jobis.api.admin.me.AdminMeViews.AdminMe;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 관리자 내 계정: 내 정보 조회·수정과 최근 로그인 기록 (SC-38, ADR-0086). 비밀번호 변경은 관리자 인증 API를 쓴다. */
@Service
public class AdminMeService {

  static final int RECENT_LOGIN_LIMIT = 10;

  private final MemberRepository memberRepository;
  private final AdminAccountService accountService;
  private final AdminLoginHistoryRepository loginHistoryRepository;
  private final Clock clock;

  public AdminMeService(
      MemberRepository memberRepository,
      AdminAccountService accountService,
      AdminLoginHistoryRepository loginHistoryRepository,
      Clock clock) {
    this.memberRepository = memberRepository;
    this.accountService = accountService;
    this.loginHistoryRepository = loginHistoryRepository;
    this.clock = clock;
  }

  @Transactional
  public AdminMe get(Long adminId) {
    Member admin = findAdmin(adminId);
    return view(admin, accountService.profileOf(admin));
  }

  /** 본인은 소속·업무 연락처를 고치고, 실명은 비어 있을 때만 한 번 입력한다. */
  @Transactional
  public AdminMe update(Long adminId, UpdateMyAdminProfileRequest request) {
    Member admin = findAdmin(adminId);
    AdminProfile profile = accountService.profileOf(admin);
    String realName = trimToNull(request.realName());
    if (realName != null
        && profile.getRealName() != null
        && !profile.getRealName().equals(realName)) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST,
          "REAL_NAME_CHANGE_NOT_ALLOWED",
          "실명은 최고 관리자에게 수정을 요청해 주세요.");
    }
    accountService.applyProfile(
        adminId,
        admin,
        profile,
        realName == null ? profile.getRealName() : realName,
        request.department().trim(),
        trimToNull(request.workPhone()));
    return view(admin, profile);
  }

  @Transactional(readOnly = true)
  public List<AdminLogin> recentLogins(Long adminId) {
    Instant now = clock.instant();
    return loginHistoryRepository
        .findRecent(adminId, PageRequest.of(0, RECENT_LOGIN_LIMIT))
        .stream()
        .map(record -> AdminLogin.from(record, now))
        .toList();
  }

  private Member findAdmin(Long adminId) {
    return memberRepository
        .findById(adminId)
        .filter(Member::isAdmin)
        .orElseThrow(
            () ->
                new AdminException(
                    HttpStatus.NOT_FOUND, "ADMIN_ACCOUNT_NOT_FOUND", "관리자 계정을 찾을 수 없습니다."));
  }

  private static AdminMe view(Member admin, AdminProfile profile) {
    return new AdminMe(
        admin.getId(),
        admin.getEmail(),
        admin.getNickname(),
        profile.getLevel(),
        profile.getRealName(),
        profile.getDepartment(),
        profile.getWorkPhone(),
        admin.getCreatedAt());
  }

  private static String trimToNull(String value) {
    return value == null || value.isBlank() ? null : value.trim();
  }
}
