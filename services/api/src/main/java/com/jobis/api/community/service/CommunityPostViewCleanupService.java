package com.jobis.api.community.service;

import com.jobis.api.community.repository.CommunityPostViewRepository;
import java.time.Instant;
import java.time.LocalDate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 보관 기간이 지난 글 조회 기록을 지운다. 글의 조회 수는 그대로 둔다. 시스템 동작이라 감사 로그 대신 건수만 돌려준다. */
@Service
public class CommunityPostViewCleanupService {

  private final CommunityPostViewRepository viewRepository;
  private final CommunityProperties properties;

  public CommunityPostViewCleanupService(
      CommunityPostViewRepository viewRepository, CommunityProperties properties) {
    this.viewRepository = viewRepository;
    this.properties = properties;
  }

  /** 오늘(한국 날짜) 포함 최근 보관 기간의 날짜는 남긴다. 7일이면 오늘과 이전 7일 기록이 남는다. 기준 시각을 받아 테스트에서 날짜를 정할 수 있게 한다. */
  @Transactional
  public int run(Instant now) {
    LocalDate today = CommunityPostService.viewDate(now);
    return viewRepository.deleteViewedBefore(today.minusDays(properties.viewRetention().toDays()));
  }
}
