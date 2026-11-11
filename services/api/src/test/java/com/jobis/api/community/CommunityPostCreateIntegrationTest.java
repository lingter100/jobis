package com.jobis.api.community;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.community.domain.CommunityPollOption;
import com.jobis.api.community.domain.PostType;
import com.jobis.api.community.repository.CommunityPollOptionRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import jakarta.servlet.http.Cookie;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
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

@SpringBootTest
@AutoConfigureMockMvc
class CommunityPostCreateIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;
  @Autowired MemberOAuthIdentityRepository oauthIdentityRepository;
  @Autowired MemberSessionRepository sessionRepository;
  @Autowired CommunityPostRepository postRepository;
  @Autowired CommunityPollOptionRepository pollOptionRepository;
  @Autowired JdbcTemplate jdbcTemplate;

  private Cookie session;

  @BeforeEach
  void setUp() throws Exception {
    cleanDatabase();
    session = signup("author@example.com", "글쓴 고양이");
  }

  @AfterEach
  void cleanDatabase() {
    jdbcTemplate.update("DELETE FROM community_post_view");
    pollOptionRepository.deleteAll();
    postRepository.deleteAll();
    sessionRepository.deleteAll();
    oauthIdentityRepository.deleteAll();
    credentialRepository.deleteAll();
    memberRepository.deleteAll();
  }

  @Test
  void normalPostIsCreatedAndAppearsInFeedImmediately() throws Exception {
    MvcResult result =
        create(
                """
                {"type":"NORMAL","title":"  합격 메일 회신 기한을 놓쳤어요  ","body":"비슷한 경험 있으신가요?"}
                """)
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.id").isNumber())
            .andReturn();
    Number id = JsonPath.read(result.getResponse().getContentAsString(), "$.id");

    mockMvc
        .perform(get("/api/v1/community/posts").cookie(session).param("sort", "LATEST"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].id").value(id.longValue()))
        .andExpect(jsonPath("$.items[0].title").value("합격 메일 회신 기한을 놓쳤어요"))
        .andExpect(jsonPath("$.items[0].type").value("NORMAL"))
        .andExpect(jsonPath("$.items[0].author.nickname").value("글쓴 고양이"));
  }

  @Test
  void pollPostSavesOptionsInOrderAndAllowsEmptyBody() throws Exception {
    MvcResult result =
        create(
                """
                {"type":"POLL","title":"서류 광탈 vs 최종 불합","options":[" 서류 광탈 ","최종 불합"]}
                """)
            .andExpect(status().isCreated())
            .andReturn();
    Number id = JsonPath.read(result.getResponse().getContentAsString(), "$.id");

    List<CommunityPollOption> options =
        pollOptionRepository.findByPostIdOrderBySortOrder(id.longValue());
    assertThat(options)
        .extracting(CommunityPollOption::getLabel)
        .containsExactly("서류 광탈", "최종 불합");
    assertThat(options)
        .extracting(CommunityPollOption::getSortOrder)
        .containsExactly((short) 1, (short) 2);
    assertThat(postRepository.findById(id.longValue()).orElseThrow().getType())
        .isEqualTo(PostType.POLL);
  }

  @Test
  void authorIsSessionMember() throws Exception {
    create(
            """
            {"type":"NORMAL","title":"제목","body":"본문"}
            """)
        .andExpect(status().isCreated());

    Long authorId =
        memberRepository.findByEmailIgnoreCase("author@example.com").orElseThrow().getId();
    assertThat(postRepository.findAll())
        .singleElement()
        .satisfies(post -> assertThat(post.getAuthor().getId()).isEqualTo(authorId));
  }

  @Test
  void titleAndBodyAreValidated() throws Exception {
    expectInvalid(
        """
        {"type":"NORMAL","title":"   ","body":"본문"}
        """,
        "title");
    expectInvalid(
        """
        {"type":"NORMAL","title":"%s","body":"본문"}
        """
            .formatted("가".repeat(101)),
        "title");
    expectInvalid(
        """
        {"type":"NORMAL","title":"제목","body":"  "}
        """,
        "body");
    expectInvalid(
        """
        {"type":"NORMAL","title":"제목","body":"%s"}
        """
            .formatted("가".repeat(5001)),
        "body");
    assertThat(postRepository.count()).isZero();
  }

  @Test
  void pollOptionsAreValidated() throws Exception {
    expectInvalid(
        """
        {"type":"POLL","title":"질문","options":["하나"]}
        """,
        "options");
    expectInvalid(
        """
        {"type":"POLL","title":"질문","options":["1","2","3","4","5","6"]}
        """,
        "options");
    expectInvalid(
        """
        {"type":"POLL","title":"질문","options":["같은 답"," 같은 답 "]}
        """,
        "options");
    expectInvalid(
        """
        {"type":"NORMAL","title":"질문","body":"본문","options":["가","나"]}
        """,
        "options");
    assertThat(postRepository.count()).isZero();
  }

  @Test
  void unknownTypeIsRejected() throws Exception {
    create(
            """
            {"type":"VIDEO","title":"제목","body":"본문"}
            """)
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
  }

  @Test
  void guestCannotCreatePost() throws Exception {
    mockMvc
        .perform(
            withCsrf(post("/api/v1/community/posts"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"type":"NORMAL","title":"제목","body":"본문"}
                    """))
        .andExpect(status().isUnauthorized());
    assertThat(postRepository.count()).isZero();
  }

  @Test
  void csrfTokenIsRequired() throws Exception {
    mockMvc
        .perform(
            post("/api/v1/community/posts")
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"type":"NORMAL","title":"제목","body":"본문"}
                    """))
        .andExpect(status().isForbidden());
  }

  private void expectInvalid(String json, String field) throws Exception {
    create(json)
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.details." + field).exists());
  }

  private ResultActions create(String json) throws Exception {
    return mockMvc.perform(
        withCsrf(post("/api/v1/community/posts"))
            .cookie(session)
            .contentType(MediaType.APPLICATION_JSON)
            .content(json));
  }

  private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request)
      throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return request.cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }

  private Cookie signup(String email, String nickname) throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                withCsrf(post("/api/v1/auth/signup"))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {
                          "email": "%s",
                          "password": "safe-password1!",
                          "nickname": "%s",
                          "termsAgreed": true,
                          "privacyAgreed": true
                        }
                        """
                            .formatted(email, nickname)))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getCookie("JOBIS_SESSION");
  }
}
