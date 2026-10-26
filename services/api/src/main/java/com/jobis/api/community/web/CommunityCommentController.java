package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityCommentService;
import com.jobis.api.community.service.CommunityViews.CommentPage;
import com.jobis.api.community.service.CommunityViews.CommentView;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 댓글 목록·작성. 모두 로그인 필요. */
@RestController
@RequestMapping("/api/v1/community/posts/{postId}/comments")
public class CommunityCommentController {

  private final CommunityCommentService commentService;

  public CommunityCommentController(CommunityCommentService commentService) {
    this.commentService = commentService;
  }

  @GetMapping
  CommentPage comments(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable Long postId,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return commentService.getComments(postId, member.id(), page, size);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  CommentView create(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable Long postId,
      @Valid @RequestBody CreateCommentRequest request) {
    return commentService.create(postId, member.id(), request.body());
  }
}
