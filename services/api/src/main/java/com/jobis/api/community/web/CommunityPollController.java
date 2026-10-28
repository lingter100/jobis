package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityPollService;
import com.jobis.api.community.service.CommunityViews.PollView;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 투표 결과 조회·참여. 모두 로그인 필요. */
@RestController
@RequestMapping("/api/v1/community/posts/{postId}")
public class CommunityPollController {

  private final CommunityPollService pollService;

  public CommunityPollController(CommunityPollService pollService) {
    this.pollService = pollService;
  }

  @GetMapping("/poll")
  PollView poll(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable Long postId) {
    return pollService.getPoll(postId, member.id());
  }

  @PostMapping("/votes")
  PollView vote(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable Long postId,
      @Valid @RequestBody VoteRequest request) {
    return pollService.vote(postId, member.id(), request.optionId());
  }
}
