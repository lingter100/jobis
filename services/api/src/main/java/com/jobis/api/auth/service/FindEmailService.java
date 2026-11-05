package com.jobis.api.auth.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberIdentity;
import com.jobis.api.auth.domain.MemberRole;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.domain.OAuthProvider;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.web.FindEmailResponse;
import com.jobis.api.common.privacy.EmailMasking;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 이름·휴대폰 번호로 가입 이메일을 찾는다 (ADR-0089).
 *
 * <p>휴대폰 번호를 인증하지 않으므로 계정에 들어갈 수 있는 정보는 주지 않고, 가린 이메일과 로그인 방법만 안내한다. 비밀번호를 잊었다면 이메일
 * 링크로 재설정한다. 관리자 계정과 탈퇴 계정은 찾지 않는다.
 */
@Service
public class FindEmailService {

  private final MemberRepository memberRepository;
  private final MemberCredentialRepository credentialRepository;
  private final MemberOAuthIdentityRepository oauthIdentityRepository;
  private final FindEmailRateLimiter rateLimiter;

  public FindEmailService(
      MemberRepository memberRepository,
      MemberCredentialRepository credentialRepository,
      MemberOAuthIdentityRepository oauthIdentityRepository,
      FindEmailRateLimiter rateLimiter) {
    this.memberRepository = memberRepository;
    this.credentialRepository = credentialRepository;
    this.oauthIdentityRepository = oauthIdentityRepository;
    this.rateLimiter = rateLimiter;
  }

  @Transactional(readOnly = true)
  public FindEmailResponse find(String realName, String phoneNumber, String remoteAddress) {
    MemberIdentity identity = MemberIdentity.of(realName, phoneNumber);
    rateLimiter.check(identity.realName() + "\n" + identity.phoneNumber(), remoteAddress);

    List<FindEmailResponse.Account> accounts = new ArrayList<>();
    for (Member member :
        memberRepository.findFindEmailCandidates(
            identity.phoneNumber(), MemberRole.USER, MemberStatus.WITHDRAWN)) {
      if (identity.realName().equals(member.getRealName())) {
        accounts.add(
            new FindEmailResponse.Account(
                EmailMasking.mask(member.getEmail()), loginMethods(member)));
      }
    }
    return new FindEmailResponse(List.copyOf(accounts));
  }

  private List<String> loginMethods(Member member) {
    List<String> methods = new ArrayList<>();
    if (credentialRepository.existsById(member.getId())) {
      methods.add("LOCAL");
    }
    if (oauthIdentityRepository
        .findByMemberIdAndProvider(member.getId(), OAuthProvider.GOOGLE)
        .isPresent()) {
      methods.add("GOOGLE");
    }
    return List.copyOf(methods);
  }
}
