package com.jobis.api.community.service;

import org.springframework.data.domain.Sort;

/** 피드 정렬. 모두 내림차순이고 같으면 최신 글(id 큰 쪽)이 앞선다. */
public enum CommunityPostSort {
  POPULAR("likeCount"),
  VIEWS("viewCount"),
  COMMENTS("commentCount"),
  LATEST("createdAt");

  private final String property;

  CommunityPostSort(String property) {
    this.property = property;
  }

  Sort toSort() {
    return Sort.by(Sort.Order.desc(property), Sort.Order.desc("id"));
  }
}
