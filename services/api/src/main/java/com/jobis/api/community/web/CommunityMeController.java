package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityActivityService;
import com.jobis.api.community.service.CommunityViews.FeedPage;
import com.jobis.api.community.service.CommunityViews.MyCommentPage;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 내 활동: 내 댓글·좋아요한 글 (S15P31B103-288). 로그인 필요. 본인 것만 조회한다. */
@RestController
@RequestMapping("/api/v1/community/me")
public class CommunityMeController {

  private final CommunityActivityService activityService;

  public CommunityMeController(CommunityActivityService activityService) {
    this.activityService = activityService;
  }

  @GetMapping("/comments")
  MyCommentPage comments(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return activityService.myComments(member.id(), page, size);
  }

  @GetMapping("/likes")
  FeedPage likes(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return activityService.likedPosts(member.id(), page, size);
  }
}
