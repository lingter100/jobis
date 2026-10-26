package com.jobis.api.auth.repository;

import com.jobis.api.auth.domain.MemberOAuthIdentity;
import com.jobis.api.auth.domain.OAuthProvider;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MemberOAuthIdentityRepository extends JpaRepository<MemberOAuthIdentity, Long> {

  Optional<MemberOAuthIdentity> findByProviderAndProviderSubject(
      OAuthProvider provider, String providerSubject);

  Optional<MemberOAuthIdentity> findByMemberIdAndProvider(Long memberId, OAuthProvider provider);
}
