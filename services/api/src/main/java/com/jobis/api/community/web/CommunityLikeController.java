package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityLikeService;
import com.jobis.api.community.service.CommunityViews.LikeState;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 좋아요·취소. 로그인 필요. 같은 요청을 반복해도 결과가 같다. */
@RestController
@RequestMapping("/api/v1/community/posts/{postId}/likes")
public class CommunityLikeController {

  private final CommunityLikeService likeService;

  public CommunityLikeController(CommunityLikeService likeService) {
    this.likeService = likeService;
  }

  @PostMapping
  LikeState like(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable Long postId) {
    return likeService.like(postId, member.id());
  }

  @DeleteMapping
  LikeState unlike(
      @AuthenticationPrincipal AuthenticatedMember member, @PathVariable Long postId) {
    return likeService.unlike(postId, member.id());
  }
}
