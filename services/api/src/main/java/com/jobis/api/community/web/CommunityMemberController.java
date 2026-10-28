package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityFeedService;
import com.jobis.api.community.service.CommunityViews.MemberPosts;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 사용자별 작성 글 목록. 로그인 필요. 회원은 ID와 가명만 응답한다. */
@RestController
@RequestMapping("/api/v1/community/members/{memberId}")
public class CommunityMemberController {

  private final CommunityFeedService feedService;

  public CommunityMemberController(CommunityFeedService feedService) {
    this.feedService = feedService;
  }

  @GetMapping("/posts")
  MemberPosts posts(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable Long memberId,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return feedService.getMemberPosts(member.id(), memberId, page, size);
  }
}
