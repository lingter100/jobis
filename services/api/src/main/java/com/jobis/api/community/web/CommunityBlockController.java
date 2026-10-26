package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityBlockService;
import com.jobis.api.community.service.CommunityViews.BlockList;
import com.jobis.api.community.service.CommunityViews.BlockedMember;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 차단 목록·차단·해제. 모두 로그인 필요. 차단·해제는 반복해도 결과가 같다. */
@RestController
@RequestMapping("/api/v1/community/blocks")
public class CommunityBlockController {

  private final CommunityBlockService blockService;

  public CommunityBlockController(CommunityBlockService blockService) {
    this.blockService = blockService;
  }

  @GetMapping
  BlockList blocks(@AuthenticationPrincipal AuthenticatedMember member) {
    return blockService.getBlocks(member.id());
  }

  @PostMapping
  BlockedMember block(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody BlockRequest request) {
    return blockService.block(member.id(), request.memberId());
  }

  @DeleteMapping("/{memberId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void unblock(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable Long memberId) {
    blockService.unblock(member.id(), memberId);
  }
}
