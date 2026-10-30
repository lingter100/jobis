package com.jobis.api.auth.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberOAuthIdentity;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.domain.OAuthProvider;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.web.AccountProfileResponse;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AccountService {

  private final MemberRepository memberRepository;
  private final MemberCredentialRepository credentialRepository;
  private final MemberOAuthIdentityRepository oauthIdentityRepository;
  private final Clock clock;

  public AccountService(
      MemberRepository memberRepository,
      MemberCredentialRepository credentialRepository,
      MemberOAuthIdentityRepository oauthIdentityRepository,
      Clock clock) {
    this.memberRepository = memberRepository;
    this.credentialRepository = credentialRepository;
    this.oauthIdentityRepository = oauthIdentityRepository;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public AccountProfileResponse getProfile(Long memberId) {
    Member member = availableMember(memberId, false);
    return profile(member);
  }

  @Transactional
  public AccountProfileResponse updateNickname(Long memberId, String requestedNickname) {
    String nickname = requestedNickname.trim();
    if (nickname.length() < 2 || nickname.length() > 30) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST, "INVALID_NICKNAME", "닉네임은 공백을 제외하고 2자 이상 30자 이하여야 합니다.");
    }

    Member member = availableMember(memberId, true);
    if (member.getNickname().equals(nickname)) {
      return profile(member);
    }
    if (memberRepository.existsByNicknameIgnoreCaseAndIdNot(nickname, memberId)) {
      throw nicknameConflict();
    }

    member.updateNickname(nickname, clock.instant());
    try {
      memberRepository.saveAndFlush(member);
    } catch (DataIntegrityViolationException exception) {
      throw nicknameConflict();
    }
    return profile(member);
  }

  private Member availableMember(Long memberId, boolean forUpdate) {
    Optional<Member> found =
        forUpdate
            ? memberRepository.findByIdForUpdate(memberId)
            : memberRepository.findById(memberId);
    Member member =
        found.orElseThrow(
            () ->
                new AuthException(
                    HttpStatus.UNAUTHORIZED, "AUTHENTICATION_REQUIRED", "로그인이 필요합니다."));
    if (member.getStatus() != MemberStatus.ACTIVE || member.getDeletedAt() != null) {
      throw new AuthException(
          HttpStatus.FORBIDDEN, "ACCOUNT_UNAVAILABLE", "사용할 수 없는 계정입니다.");
    }
    return member;
  }

  private AccountProfileResponse profile(Member member) {
    boolean local = credentialRepository.existsById(member.getId());
    Optional<MemberOAuthIdentity> google =
        oauthIdentityRepository.findByMemberIdAndProvider(member.getId(), OAuthProvider.GOOGLE);
    List<String> methods = new ArrayList<>();
    if (local) {
      methods.add("LOCAL");
    }
    if (google.isPresent()) {
      methods.add("GOOGLE");
    }
    boolean emailVerified =
        member.isEmailVerified()
            || google
                .filter(MemberOAuthIdentity::isEmailVerified)
                .map(MemberOAuthIdentity::getProviderEmail)
                .map(email -> email.equalsIgnoreCase(member.getEmail()))
                .orElse(false);
    return new AccountProfileResponse(
        member.getId(),
        member.getEmail(),
        member.getNickname(),
        emailVerified,
        List.copyOf(methods));
  }

  private AuthException nicknameConflict() {
    return new AuthException(
        HttpStatus.CONFLICT, "NICKNAME_ALREADY_EXISTS", "이미 사용 중인 닉네임입니다.");
  }
}
