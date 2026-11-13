package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityFeedService;
import com.jobis.api.community.service.CommunityPostService;
import com.jobis.api.community.service.CommunityPostSort;
import com.jobis.api.community.service.CommunitySearchService;
import com.jobis.api.community.service.CommunityViews.FeedPage;
import com.jobis.api.community.service.CommunityViews.PopularPosts;
import com.jobis.api.community.service.CommunityViews.PostDetail;
import com.jobis.api.community.service.CommunityViews.SearchPage;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/community/posts")
public class CommunityPostController {

  private final CommunityFeedService feedService;
  private final CommunityPostService postService;
  private final CommunitySearchService searchService;

  public CommunityPostController(
      CommunityFeedService feedService,
      CommunityPostService postService,
      CommunitySearchService searchService) {
    this.feedService = feedService;
    this.postService = postService;
    this.searchService = searchService;
  }

  /** 비로그인도 호출할 수 있다. 이때 member는 null이고 상위 4개만 응답한다. */
  @GetMapping
  FeedPage feed(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(defaultValue = "POPULAR") CommunityPostSort sort,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return feedService.getFeed(viewerId(member), sort, page, size);
  }

  /** 로그인 필요. 제목·본문·주제 이름 검색(띄어쓰기 무시·자판 변환), 최신순 (S15P31B103-288). */
  @GetMapping("/search")
  SearchPage search(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return searchService.search(member.id(), q, page, size);
  }

  /** 인증 선택. topicId를 주면 그 주제의 인기글이다. */
  @GetMapping("/popular")
  PopularPosts popular(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(required = false) Long topicId) {
    return feedService.getPopular(viewerId(member), topicId);
  }

  /** 로그인 필요. 작성자가 아닌 회원이 그날(한국 날짜) 처음 열 때만 조회 수가 1 오른다. */
  @GetMapping("/{postId}")
  PostDetail detail(
      @AuthenticationPrincipal AuthenticatedMember member, @PathVariable Long postId) {
    return postService.getDetail(postId, member.id());
  }

  /** 로그인 필요. 작성자는 세션의 회원으로 기록한다. */
  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  Map<String, Long> create(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody CreatePostRequest request) {
    Long postId =
        postService.create(
            member.id(),
            request.type(),
            request.title(),
            request.body(),
            request.options(),
            request.topicName());
    return Map.of("id", postId);
  }

  /** 로그인 필요. 본인 글만 삭제(숨김)할 수 있고, 이미 삭제한 글이어도 204다. */
  @DeleteMapping("/{postId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable Long postId) {
    postService.deleteByAuthor(postId, member.id());
  }

  private static Long viewerId(AuthenticatedMember member) {
    return member == null ? null : member.id();
  }
}
