package com.jobis.api.notice;

import java.time.Instant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 삭제한 지 보관 기간이 지난 공지를 실제로 지운다. 시스템 동작이라 감사 로그 대신 건수만 돌려준다. */
@Service
public class NoticeCleanupService {

  private final NoticeRepository noticeRepository;
  private final NoticeProperties properties;

  public NoticeCleanupService(NoticeRepository noticeRepository, NoticeProperties properties) {
    this.noticeRepository = noticeRepository;
    this.properties = properties;
  }

  /** 기준 시각을 받아 테스트에서 날짜를 정해 확인할 수 있게 한다. */
  @Transactional
  public int run(Instant now) {
    return noticeRepository.deleteAllDeletedBefore(now.minus(properties.deletedRetention()));
  }
}
