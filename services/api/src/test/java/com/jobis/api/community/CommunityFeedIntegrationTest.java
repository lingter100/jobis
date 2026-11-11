package com.jobis.api.community;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.domain.PostType;
import com.jobis.api.community.repository.CommunityPostRepository;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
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

@SpringBootTest
@AutoConfigureMockMvc
class CommunityFeedIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbcTemplate;
  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;
  @Autowired MemberOAuthIdentityRepository oauthIdentityRepository;
  @Autowired MemberSessionRepository sessionRepository;
  @Autowired CommunityPostRepository postRepository;

  private Member writer;

  @BeforeEach
  void setUp() {
    cleanDatabase();
    writer = memberRepository.save(new Member("writer@example.com", "무서운 모기", Instant.now()));
  }

  /** 다른 테스트의 회원 삭제가 커뮤니티 FK에 막히지 않도록 끝난 뒤에도 정리한다. */
  @AfterEach
  void cleanDatabase() {
    jdbcTemplate.update("DELETE FROM community_post_view");
    jdbcTemplate.update("DELETE FROM community_member_block");
    jdbcTemplate.update("DELETE FROM community_poll_option");
    postRepository.deleteAll();
    jdbcTemplate.update("DELETE FROM community_topic");
    sessionRepository.deleteAll();
    oauthIdentityRepository.deleteAll();
    credentialRepository.deleteAll();
    memberRepository.deleteAll();
  }

  @Test
  void guestSeesOnlyTopFourPostsByLikes() throws Exception {
    for (int likes = 1; likes <= 6; likes++) {
      CommunityPost post = savePost(writer, "좋아요 " + likes, Instant.now());
      setCounts(post, likes, 0, 0);
    }

    mockMvc
        .perform(get("/api/v1/community/posts").param("size", "50"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.limited").value(true))
        .andExpect(jsonPath("$.hasNext").value(false))
        .andExpect(jsonPath("$.items.length()").value(4))
        .andExpect(jsonPath("$.items[0].title").value("좋아요 6"))
        .andExpect(jsonPath("$.items[3].title").value("좋아요 3"));

    mockMvc
        .perform(get("/api/v1/community/posts").param("page", "1"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.page").value(0))
        .andExpect(jsonPath("$.items[0].title").value("좋아요 6"));
  }

  @Test
  void sortsByViewsCommentsAndLatest() throws Exception {
    Instant now = Instant.now();
    CommunityPost manyViews = savePost(writer, "조회 많음", now.minusSeconds(30));
    CommunityPost manyComments = savePost(writer, "댓글 많음", now.minusSeconds(20));
    CommunityPost newest = savePost(writer, "가장 최신", now);
    setCounts(manyViews, 0, 1, 100);
    setCounts(manyComments, 0, 9, 1);
    setCounts(newest, 0, 0, 0);

    assertFirstTitle("VIEWS", "조회 많음");
    assertFirstTitle("COMMENTS", "댓글 많음");
    assertFirstTitle("LATEST", "가장 최신");
  }

  @Test
  void sameCountShowsNewerPostFirst() throws Exception {
    savePost(writer, "먼저 쓴 글", Instant.now().minusSeconds(60));
    savePost(writer, "나중에 쓴 글", Instant.now());

    assertFirstTitle("POPULAR", "나중에 쓴 글");
  }

  @Test
  void signedInViewerPaginatesAndDoesNotSeeBlockedAuthors() throws Exception {
    Cookie viewer = signup("viewer@example.com", "살펴보는 풍뎅이");
    Long viewerId =
        memberRepository.findByEmailIgnoreCase("viewer@example.com").orElseThrow().getId();
    Member blocked =
        memberRepository.save(new Member("blocked@example.com", "차단될 사람", Instant.now()));
    savePost(blocked, "차단한 사람의 글", Instant.now());
    for (int i = 1; i <= 3; i++) {
      savePost(writer, "보이는 글 " + i, Instant.now().minusSeconds(10 - i));
    }
    jdbcTemplate.update(
        "INSERT INTO community_member_block (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)",
        viewerId,
        blocked.getId(),
        Timestamp.from(Instant.now()));

    mockMvc
        .perform(
            get("/api/v1/community/posts")
                .cookie(viewer)
                .param("sort", "LATEST")
                .param("size", "2"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.limited").value(false))
        .andExpect(jsonPath("$.hasNext").value(true))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].title").value("보이는 글 3"));

    mockMvc
        .perform(
            get("/api/v1/community/posts")
                .cookie(viewer)
                .param("sort", "LATEST")
                .param("size", "2")
                .param("page", "1"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.hasNext").value(false))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].title").value("보이는 글 1"));

    // 비로그인에게는 차단 관계가 없으므로 같은 글이 보인다.
    mockMvc
        .perform(get("/api/v1/community/posts").param("sort", "LATEST"))
        .andExpect(jsonPath("$.items[0].title").value("차단한 사람의 글"));
  }

  @Test
  void authorIsExposedByNicknameOnly() throws Exception {
    savePost(writer, "가명 확인", Instant.now());

    mockMvc
        .perform(get("/api/v1/community/posts"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].author.memberId").value(writer.getId()))
        .andExpect(jsonPath("$.items[0].author.nickname").value("무서운 모기"))
        .andExpect(jsonPath("$.items[0].author.email").doesNotExist())
        .andExpect(jsonPath("$.items[0].type").value("NORMAL"));
  }

  @Test
  void hiddenPostsAreExcluded() throws Exception {
    CommunityPost hidden = savePost(writer, "숨긴 글", Instant.now());
    savePost(writer, "보이는 글", Instant.now().minusSeconds(10));
    jdbcTemplate.update(
        "UPDATE community_post SET deleted_at = ? WHERE id = ?",
        Timestamp.from(Instant.now()),
        hidden.getId());

    mockMvc
        .perform(get("/api/v1/community/posts").param("sort", "LATEST"))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].title").value("보이는 글"));
  }

  @Test
  void popularPostsUseFortyEightHourWindowAndWeightedScore() throws Exception {
    Instant now = Instant.now();
    CommunityPost old = savePost(writer, "오래된 글", now.minus(Duration.ofHours(49)));
    CommunityPost likes = savePost(writer, "좋아요 많은 글", now.minus(Duration.ofHours(1)));
    CommunityPost views = savePost(writer, "조회 많은 글", now.minus(Duration.ofHours(2)));
    setCounts(old, 100, 100, 100);
    setCounts(likes, 5, 0, 0); // 15점
    setCounts(views, 0, 1, 10); // 12점

    mockMvc
        .perform(get("/api/v1/community/posts/popular"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].title").value("좋아요 많은 글"))
        .andExpect(jsonPath("$.items[1].title").value("조회 많은 글"))
        .andExpect(jsonPath("$.items[0].author.nickname").value("무서운 모기"));
  }

  /** 기본 점수가 낮아도 최근 글이 앞설 수 있다: 감쇠 점수 = 기본 점수 × 0.5^(경과 시간 / 24시간) (S15P31B103-288). */
  @Test
  void popularPostsDecayWithAgeSoRecentPostsComeFirst() throws Exception {
    Instant now = Instant.now();
    CommunityPost older = savePost(writer, "어제 많이 본 글", now.minus(Duration.ofHours(30)));
    CommunityPost recent = savePost(writer, "방금 뜨는 글", now.minus(Duration.ofHours(1)));
    setCounts(older, 4, 2, 4); // 20점 × 0.5^(30/24) ≈ 8.4
    setCounts(recent, 2, 2, 0); // 10점 × 0.5^(1/24) ≈ 9.7

    mockMvc
        .perform(get("/api/v1/community/posts/popular"))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.items[0].title").value("방금 뜨는 글"))
        .andExpect(jsonPath("$.items[1].title").value("어제 많이 본 글"));
  }

  @Test
  void popularPostsWithSameScorePreferNewerPost() throws Exception {
    Instant now = Instant.now();
    CommunityPost oldest = savePost(writer, "먼저 쓴 글", now.minus(Duration.ofHours(10)));
    CommunityPost newer = savePost(writer, "나중에 쓴 글", now.minus(Duration.ofHours(5)));
    CommunityPost sameTime = savePost(writer, "같은 시각 나중 글", now.minus(Duration.ofHours(5)));
    setCounts(oldest, 3, 0, 0);
    setCounts(newer, 3, 0, 0);
    setCounts(sameTime, 3, 0, 0);

    // 작성 시각이 최근일수록 앞서고, 작성 시각까지 같으면 id가 큰 글이 앞선다.
    mockMvc
        .perform(get("/api/v1/community/posts/popular"))
        .andExpect(jsonPath("$.items[0].title").value("같은 시각 나중 글"))
        .andExpect(jsonPath("$.items[1].title").value("나중에 쓴 글"))
        .andExpect(jsonPath("$.items[2].title").value("먼저 쓴 글"));
  }

  @Test
  void popularPostsAreLimitedToTen() throws Exception {
    for (int i = 0; i < 12; i++) {
      savePost(writer, "글 " + i, Instant.now());
    }

    mockMvc
        .perform(get("/api/v1/community/posts/popular"))
        .andExpect(jsonPath("$.items.length()").value(10));
  }

  @Test
  void unknownSortIsRejected() throws Exception {
    mockMvc
        .perform(get("/api/v1/community/posts").param("sort", "RANDOM"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.details.sort").exists());
  }

  private void assertFirstTitle(String sort, String title) throws Exception {
    mockMvc
        .perform(get("/api/v1/community/posts").param("sort", sort))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].title").value(title));
  }

  private CommunityPost savePost(Member author, String title, Instant createdAt) {
    return postRepository.save(new CommunityPost(author, PostType.NORMAL, title, "본문", createdAt));
  }

  private void setCounts(CommunityPost post, int likes, int comments, int views) {
    jdbcTemplate.update(
        "UPDATE community_post SET like_count = ?, comment_count = ?, view_count = ? WHERE id = ?",
        likes,
        comments,
        views,
        post.getId());
  }

  private Cookie signup(String email, String nickname) throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    MvcResult result =
        mockMvc
            .perform(
                post("/api/v1/auth/signup")
                    .cookie(csrfCookie)
                    .header("X-XSRF-TOKEN", token)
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
