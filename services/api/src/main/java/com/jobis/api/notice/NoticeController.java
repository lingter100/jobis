package com.jobis.api.notice;

import com.jobis.api.notice.NoticeViews.NoticeDetail;
import com.jobis.api.notice.NoticeViews.NoticePage;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 게시된 공지 조회. 로그인 없이 볼 수 있다. */
@RestController
@RequestMapping("/api/v1/notices")
public class NoticeController {

  private final NoticeService noticeService;

  public NoticeController(NoticeService noticeService) {
    this.noticeService = noticeService;
  }

  @GetMapping
  NoticePage list(
      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
    return noticeService.published(page, size);
  }

  @GetMapping("/{noticeId}")
  NoticeDetail detail(@PathVariable Long noticeId) {
    return noticeService.publishedDetail(noticeId);
  }
}
