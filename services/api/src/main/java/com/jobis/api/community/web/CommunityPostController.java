package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityFeedService;
import com.jobis.api.community.service.CommunityPostSort;
import com.jobis.api.community.service.CommunityViews.FeedPage;
import com.jobis.api.community.service.CommunityViews.PopularPosts;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/community/posts")
public class CommunityPostController {

  private final CommunityFeedService feedService;

  public CommunityPostController(CommunityFeedService feedService) {
    this.feedService = feedService;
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

  @GetMapping("/popular")
  PopularPosts popular(@AuthenticationPrincipal AuthenticatedMember member) {
    return feedService.getPopular(viewerId(member));
  }

  private static Long viewerId(AuthenticatedMember member) {
    return member == null ? null : member.id();
  }
}
