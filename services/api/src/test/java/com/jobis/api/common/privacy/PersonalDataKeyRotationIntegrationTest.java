package com.jobis.api.common.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberIdentity;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.service.FindEmailRateLimiter;
import com.jobis.api.auth.service.FindEmailService;
import com.jobis.api.auth.web.FindEmailResponse;
import java.time.Instant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 해시 키를 교체하는 동안의 아이디 찾기 (ADR-0089, ADR-0159). 옛 해시 키로 저장된 회원도 찾을 수 있고, 해시를 다시 만든 뒤에도 그대로
 * 찾아야 한다.
 *
 * <p>설정을 바꾼 전용 Spring 컨텍스트를 만들지 않고 다른 통합 테스트와 같은 기본 컨텍스트를 쓴다. 통합 테스트는 같은 H2 DB({@code
 * jdbc:h2:mem:jobis})를 나눠 쓰는데, 컨텍스트 종류가 늘어 캐시에서 밀려난 컨텍스트가 닫히면 그 DB의 표를 지워 다른 테스트가 실패한다.
 * 그래서 이전 키가 설정된 암호화 도구와 서비스는 여기서 직접 만든다. 암호문을 옛 암호화 키에서 새 키로 옮기는 것은 {@link
 * PersonalDataRekeyServiceTest}가 확인한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class PersonalDataKeyRotationIntegrationTest {

  // 현재 키는 테스트 설정(application.yml)과 같은 값이다. 이전 해시 키만 따로 둔다.
  private static final String CURRENT_KEY = "am9iaXMtdGVzdC1vbmx5LWVuY3J5cHRpb24ta2V5LTE=";
  private static final String CURRENT_HASH = "am9iaXMtdGVzdC1vbmx5LWhhc2gta2V5LTAwMDAwMDE=";
  private static final String OLD_KEY = "am9iaXMtdGVzdC1vbmx5LWVuY3J5cHRpb24ta2V5LTI=";
  private static final String OLD_HASH = "am9iaXMtdGVzdC1vbmx5LWhhc2gta2V5LTAwMDAwMDI=";
  // 요청 제한이 같은 컨텍스트의 다른 테스트와 섞이지 않게 이 테스트만 쓰는 이름·번호를 둔다.
  private static final String EMAIL = "rotate@example.com";
  private static final String NAME = "키교체";
  private static final String PHONE = "01044445555";

  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;
  @Autowired MemberOAuthIdentityRepository oauthIdentityRepository;
  @Autowired FindEmailRateLimiter rateLimiter;
  @Autowired JdbcTemplate jdbc;
  @Autowired PersonalDataCipher cipher;

  /** 같은 DB를 쓰는 다른 테스트의 회원은 건드리지 않고 이 테스트가 만든 회원만 지운다. */
  @AfterEach
  void deleteTestMember() {
    jdbc.update("DELETE FROM app_member WHERE email = ?", EMAIL);
  }

  @Test
  void memberStoredWithOldHashKeyIsFoundDuringRotationAndAfterRehash() {
    PersonalDataCipher rotating =
        new PersonalDataCipher(CURRENT_KEY, CURRENT_HASH, OLD_KEY, OLD_HASH);
    PersonalDataCipher oldCipher = new PersonalDataCipher(OLD_KEY, OLD_HASH, null, null);
    assertThat(rotating.currentCipherPrefix()).isEqualTo(cipher.currentCipherPrefix());

    Instant now = Instant.now();
    Member member = new Member(EMAIL, "키교체회원", now);
    member.updateIdentity(new MemberIdentity(NAME, PHONE), cipher.phoneHash(PHONE), now);
    Long memberId = memberRepository.save(member).getId();
    // 해시 키를 바꾸기 전에 가입한 회원처럼 옛 키로 만든 해시로 바꿔 둔다.
    jdbc.update(
        "UPDATE app_member SET phone_number_hash = ? WHERE id = ?",
        oldCipher.phoneHash(PHONE),
        memberId);

    // 이전 키가 없는 설정에서는 찾지 못하고, 교체 중인 설정에서는 옛 해시로도 찾는다.
    assertThat(findEmail(cipher, "203.0.113.10").accounts()).isEmpty();
    FindEmailResponse duringRotation = findEmail(rotating, "203.0.113.11");
    assertThat(duringRotation.accounts()).hasSize(1);
    assertThat(duringRotation.accounts().get(0).maskedEmail()).isEqualTo("ro**@example.com");

    // 해시를 다시 만들면 현재 키의 해시가 되고, 이전 키 없이도 찾는다.
    PersonalDataRekeyService rekeyService = new PersonalDataRekeyService(jdbc, rotating);
    assertThat(rekeyService.rekey()).isEqualTo(new PersonalDataRekeyService.Result(0, 1));
    assertThat(
            jdbc.queryForObject(
                "SELECT phone_number_hash FROM app_member WHERE id = ?", String.class, memberId))
        .isEqualTo(cipher.phoneHash(PHONE));
    assertThat(findEmail(cipher, "203.0.113.12").accounts()).hasSize(1);
    assertThat(rekeyService.rekey()).isEqualTo(new PersonalDataRekeyService.Result(0, 0));
  }

  private FindEmailResponse findEmail(PersonalDataCipher lookupCipher, String remoteAddress) {
    return new FindEmailService(
            memberRepository,
            credentialRepository,
            oauthIdentityRepository,
            rateLimiter,
            lookupCipher)
        .find(NAME, "010-4444-5555", remoteAddress);
  }
}
