package com.jobis.api.community.repository;

/** 주제와 그 주제의 보이는 글 수. */
public record CommunityTopicCount(Long id, String name, Long postCount) {}
