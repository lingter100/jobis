package com.jobis.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberIdentity;
import com.jobis.api.auth.domain.MemberOAuthIdentity;
import com.jobis.api.auth.domain.OAuthProvider;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.common.privacy.PersonalDataCipher;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** 가입 이름·휴대폰 번호 수집과 아이디(이메일) 찾기 (ADR-0089). 이름·번호는 DB에 암호문으로 저장한다 (ADR-0159). */
@SpringBootTest
@AutoConfigureMockMvc
class FindEmailIntegrationTest {

  /** 요청 제한이 같은 컨텍스트의 다른 테스트와 섞이지 않게 IP를 매번 바꾼다. */
  private static final AtomicInteger IP_SEQUENCE = new AtomicInteger(1);

  @Autowired MockMvc mockMvc;
  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;
  @Autowired MemberOAuthIdentityRepository oauthIdentityRepository;
  @Autowired MemberSessionRepository sessionRepository;
  @Autowired JdbcTemplate jdbc;
  @Autowired PersonalDataCipher cipher;

  @BeforeEach
  void cleanDatabase() {
    sessionRepository.deleteAll();
    oauthIdentityRepository.deleteAll();
    credentialRepository.deleteAll();
    memberRepository.deleteAll();
  }

  @Test
  void signupStoresNormalizedIdentityAndFindEmailReturnsOnlyMaskedEmail() throws Exception {
    signup("finder@example.com", "찾기회원", "  홍길동 ", "010-1234-5678").andExpect(status().isOk());

    Member member = memberRepository.findByEmailIgnoreCase("finder@example.com").orElseThrow();
    assertThat(member.getRealName()).isEqualTo("홍길동");
    assertThat(member.getPhoneNumber()).isEqualTo("01012345678");

    // DB에는 평문이 없다. 값은 암호문이고 번호는 검색용 해시로만 찾는다.
    Map<String, Object> stored = storedIdentity(member.getId());
    assertThat((String) stored.get("real_name_enc")).startsWith("v1:").doesNotContain("홍길동");
    assertThat((String) stored.get("phone_number_enc"))
        .startsWith("v1:")
        .doesNotContain("01012345678");
    assertThat((String) stored.get("phone_number_hash"))
        .isEqualTo(cipher.phoneHash("01012345678"))
        .doesNotContain("01012345678");
    assertThat(cipher.decrypt((String) stored.get("real_name_enc"))).isEqualTo("홍길동");
    assertThat(cipher.decrypt((String) stored.get("phone_number_enc"))).isEqualTo("01012345678");

    findEmail("홍길동", "01012345678", nextIp())
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.accounts.length()").value(1))
        .andExpect(jsonPath("$.accounts[0].maskedEmail").value("fi**@example.com"))
        .andExpect(jsonPath("$.accounts[0].loginMethods[0]").value("LOCAL"))
        .andExpect(jsonPath("$.accounts[0].email").doesNotExist());

    findEmail("홍길순", "010-1234-5678", nextIp())
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.accounts.length()").value(0));
  }

  @Test
  void findEmailListsEveryMatchingAccountButSkipsWithdrawnAndAdminAccounts() throws Exception {
    signup("first-match@example.com", "첫번째일치", "김하나", "01099998888")
        .andExpect(status().isOk());
    Instant now = Instant.now();
    MemberIdentity identity = new MemberIdentity("김하나", "01099998888");

    Member google = new Member("google-match@example.com", "구글일치", now);
    setIdentity(google, identity, now);
    google = memberRepository.save(google);
    oauthIdentityRepository.save(
        new MemberOAuthIdentity(
            google, OAuthProvider.GOOGLE, "subject-match", "google-match@example.com", now));

    Member withdrawn = new Member("withdrawn-match@example.com", "탈퇴일치", now);
    setIdentity(withdrawn, identity, now);
    withdrawn = memberRepository.save(withdrawn);
    jdbc.update(
        "UPDATE app_member SET status='WITHDRAWN', deleted_at=? WHERE id=?",
        Timestamp.from(now),
        withdrawn.getId());

    Member admin = Member.issueAdmin("admin-match@example.com", "관리자일치", now);
    setIdentity(admin, identity, now);
    memberRepository.save(admin);

    // 같은 이름·번호라도 암호문은 계정마다 다르고, 검색용 해시만 같다.
    List<Map<String, Object>> rows =
        jdbc.queryForList(
            "SELECT real_name_enc, phone_number_enc, phone_number_hash FROM app_member"
                + " WHERE phone_number_hash IS NOT NULL");
    assertThat(rows).hasSize(4);
    assertThat(rows).extracting(row -> row.get("real_name_enc")).doesNotHaveDuplicates();
    assertThat(rows).extracting(row -> row.get("phone_number_enc")).doesNotHaveDuplicates();
    assertThat(rows)
        .extracting(row -> row.get("phone_number_hash"))
        .containsOnly(cipher.phoneHash("01099998888"));

    findEmail("김하나", "010-9999-8888", nextIp())
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.accounts.length()").value(2))
        .andExpect(jsonPath("$.accounts[0].maskedEmail").value("fi**@example.com"))
        .andExpect(jsonPath("$.accounts[1].maskedEmail").value("go**@example.com"))
        .andExpect(jsonPath("$.accounts[1].loginMethods[0]").value("GOOGLE"));
  }

  @Test
  void withdrawalClearsIdentity() throws Exception {
    Instant now = Instant.now();
    Member member = new Member("clear-identity@example.com", "탈퇴비움", now);
    setIdentity(member, new MemberIdentity("이비움", "01011112222"), now);
    member = memberRepository.save(member);
    assertThat(storedIdentity(member.getId()).values()).doesNotContainNull();

    member.withdraw(now);
    memberRepository.save(member);

    Member saved = memberRepository.findById(member.getId()).orElseThrow();
    assertThat(saved.getRealName()).isNull();
    assertThat(saved.getPhoneNumber()).isNull();
    assertThat(storedIdentity(member.getId()).values()).containsOnlyNulls();
  }

  @Test
  void withdrawalApiClearsEncryptedIdentityAndSearchHash() throws Exception {
    Cookie session = sessionOf(signup("leave@example.com", "탈퇴하는회원", "한탈퇴", "010-2222-3333"));
    Long memberId =
        memberRepository.findByEmailIgnoreCase("leave@example.com").orElseThrow().getId();
    assertThat(storedIdentity(memberId).values()).doesNotContainNull();

    mockMvc
        .perform(
            withCsrf(post("/api/v1/account/withdrawal"))
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\":\"safe-password1!\",\"confirmation\":\"회원 탈퇴\"}"))
        .andExpect(status().isNoContent());

    assertThat(storedIdentity(memberId).values()).containsOnlyNulls();
    findEmail("한탈퇴", "01022223333", nextIp())
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.accounts.length()").value(0));
  }

  @Test
  void signupAcceptsMissingIdentityButRejectsPartialOrMalformedIdentity() throws Exception {
    signup("no-identity@example.com", "정보없음", null, null).andExpect(status().isOk());
    assertThat(
            memberRepository
                .findByEmailIgnoreCase("no-identity@example.com")
                .orElseThrow()
                .getPhoneNumber())
        .isNull();

    signup("name-only@example.com", "이름만", "박이름", null)
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_MEMBER_IDENTITY"));
    signup("bad-phone@example.com", "번호오류", "박번호", "02-123-4567")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_MEMBER_IDENTITY"));
    assertThat(memberRepository.findByEmailIgnoreCase("name-only@example.com")).isEmpty();
  }

  @Test
  void accountIdentityCanBeRegisteredAndShownInProfile() throws Exception {
    Cookie session = sessionOf(signup("later@example.com", "나중등록", null, null));

    mockMvc
        .perform(
            withCsrf(put("/api/v1/account/identity"))
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"realName\":\"최나중\",\"phoneNumber\":\"011-234-5678\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.realName").value("최나중"))
        .andExpect(jsonPath("$.phoneNumber").value("0112345678"));

    // 나중에 등록한 값도 암호문과 해시로 저장되고 아이디 찾기에 쓰인다.
    Long memberId =
        memberRepository.findByEmailIgnoreCase("later@example.com").orElseThrow().getId();
    Map<String, Object> stored = storedIdentity(memberId);
    assertThat((String) stored.get("real_name_enc")).startsWith("v1:").doesNotContain("최나중");
    assertThat((String) stored.get("phone_number_hash")).isEqualTo(cipher.phoneHash("0112345678"));
    findEmail("최나중", "011-234-5678", nextIp())
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.accounts.length()").value(1));

    mockMvc
        .perform(get("/api/v1/account").cookie(session))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.realName").value("최나중"));

    mockMvc
        .perform(
            withCsrf(put("/api/v1/account/identity"))
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"realName\":\"최나중\",\"phoneNumber\":\"12345\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_MEMBER_IDENTITY"));
  }

  @Test
  void findEmailIsRateLimitedPerIdentityAndPerAddress() throws Exception {
    for (int i = 0; i < 5; i++) {
      findEmail("제한이름", "01055556666", nextIp()).andExpect(status().isOk());
    }
    findEmail("제한이름", "010-5555-6666", nextIp())
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("FIND_EMAIL_RATE_LIMITED"));

    String address = nextIp();
    for (int i = 0; i < 10; i++) {
      findEmail("주소제한" + i, "01077778888", address).andExpect(status().isOk());
    }
    findEmail("주소제한끝", "01077778888", address).andExpect(status().isTooManyRequests());
  }

  private ResultActions signup(String email, String nickname, String realName, String phone)
      throws Exception {
    String identity =
        (realName == null ? "" : ",\"realName\":\"%s\"".formatted(realName))
            + (phone == null ? "" : ",\"phoneNumber\":\"%s\"".formatted(phone));
    return mockMvc.perform(
        withCsrf(post("/api/v1/auth/signup"))
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                """
                {"email":"%s","password":"safe-password1!","nickname":"%s",
                 "termsAgreed":true,"privacyAgreed":true%s}
                """
                    .formatted(email, nickname, identity)));
  }

  /** 이름·번호와 검색용 해시를 서비스와 같은 방식으로 넣는다. */
  private void setIdentity(Member member, MemberIdentity identity, Instant now) {
    member.updateIdentity(identity, cipher.phoneHash(identity.phoneNumber()), now);
  }

  /** 엔티티를 거치지 않고 DB에 저장된 값을 그대로 읽는다. */
  private Map<String, Object> storedIdentity(Long memberId) {
    return jdbc.queryForMap(
        "SELECT real_name_enc, phone_number_enc, phone_number_hash FROM app_member WHERE id = ?",
        memberId);
  }

  private ResultActions findEmail(String realName, String phone, String remoteAddress)
      throws Exception {
    return mockMvc.perform(
        withCsrf(post("/api/v1/auth/find-email"))
            .with(
                request -> {
                  request.setRemoteAddr(remoteAddress);
                  return request;
                })
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"realName\":\"%s\",\"phoneNumber\":\"%s\"}".formatted(realName, phone)));
  }

  private static Cookie sessionOf(ResultActions signup) throws Exception {
    return signup.andExpect(status().isOk()).andReturn().getResponse().getCookie("JOBIS_SESSION");
  }

  private static String nextIp() {
    int value = IP_SEQUENCE.getAndIncrement();
    return "198.51." + (value / 250) + "." + (value % 250 + 1);
  }

  private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder)
      throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return builder.cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }
}
