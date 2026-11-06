package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityFeedService;
import com.jobis.api.community.service.CommunityPostSort;
import com.jobis.api.community.service.CommunityTopicService;
import com.jobis.api.community.service.CommunityViews.FeedPage;
import com.jobis.api.community.service.CommunityViews.TopicSummary;
import java.util.List;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 커뮤니티 주제 (WF-CMT-07). 모두 로그인 필요. */
@RestController
@RequestMapping("/api/v1/community/topics")
public class CommunityTopicController {

  private final CommunityTopicService topicService;
  private final CommunityFeedService feedService;

  public CommunityTopicController(
      CommunityTopicService topicService, CommunityFeedService feedService) {
    this.topicService = topicService;
    this.feedService = feedService;
  }

  /** 자동완성. 검색어를 포함하는 주제를 보이는 글이 많은 순으로 최대 10개. */
  @GetMapping
  List<TopicSummary> search(
      @RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "10") int limit) {
    return topicService.search(q, limit);
  }

  @GetMapping("/{topicId}")
  TopicSummary get(@PathVariable Long topicId) {
    return topicService.get(topicId);
  }

  @GetMapping("/{topicId}/posts")
  FeedPage posts(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable Long topicId,
      @RequestParam(defaultValue = "POPULAR") CommunityPostSort sort,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return feedService.getTopicPosts(member.id(), topicId, sort, page, size);
  }
}
