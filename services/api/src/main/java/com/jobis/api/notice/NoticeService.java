package com.jobis.api.notice;

import com.jobis.api.admin.audit.AdminAuditAction;
import com.jobis.api.admin.audit.AdminAuditService;
import com.jobis.api.admin.audit.AdminAuditTarget;
import com.jobis.api.notice.NoticeViews.AdminNoticeDetail;
import com.jobis.api.notice.NoticeViews.AdminNoticePage;
import com.jobis.api.notice.NoticeViews.AdminNoticeSummary;
import com.jobis.api.notice.NoticeViews.NoticeDetail;
import com.jobis.api.notice.NoticeViews.NoticePage;
import com.jobis.api.notice.NoticeViews.NoticeSummary;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 공지 조회와 관리자 작성·수정·게시·내리기·삭제 (WF-ADM-10). */
@Service
public class NoticeService {

  private static final int MAX_PAGE_SIZE = 50;

  private final NoticeRepository noticeRepository;
  private final AdminAuditService auditService;
  private final Clock clock;

  public NoticeService(
      NoticeRepository noticeRepository, AdminAuditService auditService, Clock clock) {
    this.noticeRepository = noticeRepository;
    this.auditService = auditService;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public NoticePage published(int page, int size) {
    PageRequest request = pageRequest(page, size);
    Slice<Notice> slice = noticeRepository.findPublished(clock.instant(), request);
    return new NoticePage(
        slice.map(NoticeSummary::from).getContent(),
        request.getPageNumber(),
        request.getPageSize(),
        slice.hasNext());
  }

  @Transactional(readOnly = true)
  public NoticeDetail publishedDetail(Long id) {
    return noticeRepository
        .findPublishedById(id, clock.instant())
        .map(NoticeDetail::from)
        .orElseThrow(NoticeException::notFound);
  }

  @Transactional(readOnly = true)
  public AdminNoticePage all(int page, int size) {
    PageRequest request = pageRequest(page, size);
    Instant now = clock.instant();
    Slice<Notice> slice = noticeRepository.findAllLatest(request);
    return new AdminNoticePage(
        slice.map(notice -> AdminNoticeSummary.from(notice, now)).getContent(),
        request.getPageNumber(),
        request.getPageSize(),
        slice.hasNext());
  }

  @Transactional(readOnly = true)
  public AdminNoticeDetail detail(Long id) {
    return AdminNoticeDetail.from(find(id), clock.instant());
  }

  @Transactional
  public AdminNoticeDetail create(Long adminId, NoticeRequest request) {
    Instant now = clock.instant();
    Notice notice =
        noticeRepository.save(
            new Notice(request.title().trim(), request.body(), request.pinned(), adminId, now));
    return AdminNoticeDetail.from(notice, now);
  }

  /** 초안·예약 공지만 수정한다. 게시 중이면 내린 뒤 수정한다. */
  @Transactional
  public AdminNoticeDetail update(Long id, NoticeRequest request) {
    Instant now = clock.instant();
    Notice notice = find(id);
    rejectIfPublished(notice, now);
    notice.edit(request.title().trim(), request.body(), request.pinned(), now);
    return AdminNoticeDetail.from(notice, now);
  }

  /** 초안·예약 공지만 게시(또는 예약 시각 변경)한다. 이미 게시 중이면 내린 뒤 다시 게시한다. */
  @Transactional
  public AdminNoticeDetail publish(Long adminId, Long id, Instant requestedAt) {
    Instant now = clock.instant();
    Notice notice = find(id);
    if (notice.statusAt(now) == NoticeStatus.PUBLISHED) {
      throw new NoticeException(
          HttpStatus.CONFLICT, "NOTICE_ALREADY_PUBLISHED", "이미 게시 중인 공지입니다.");
    }
    // DB DATETIME은 초 단위로 반올림하므로 지금 게시는 초 아래를 버려 미래 시각(예약)으로 저장되지 않게 한다.
    Instant publishAt =
        requestedAt == null || requestedAt.isBefore(now)
            ? now.truncatedTo(ChronoUnit.SECONDS)
            : requestedAt;
    notice.publish(publishAt, now);
    record(adminId, AdminAuditAction.NOTICE_PUBLISH, notice, publishAt);
    return AdminNoticeDetail.from(notice, now);
  }

  @Transactional
  public AdminNoticeDetail unpublish(Long adminId, Long id) {
    Instant now = clock.instant();
    Notice notice = find(id);
    if (notice.statusAt(now) == NoticeStatus.DRAFT) {
      throw new NoticeException(
          HttpStatus.CONFLICT, "NOTICE_NOT_PUBLISHED", "게시되지 않은 공지입니다.");
    }
    Instant before = notice.getPublishedAt();
    notice.unpublish(now);
    record(adminId, AdminAuditAction.NOTICE_UNPUBLISH, notice, before);
    return AdminNoticeDetail.from(notice, now);
  }

  /** 초안·예약 공지만 삭제 대기로 바꾼다. 감사 로그는 남기지 않는다. */
  @Transactional
  public void delete(Long id) {
    Instant now = clock.instant();
    Notice notice = find(id);
    rejectIfPublished(notice, now);
    notice.markDeleted(now);
  }

  private static void rejectIfPublished(Notice notice, Instant now) {
    if (notice.statusAt(now) == NoticeStatus.PUBLISHED) {
      throw NoticeException.publishedLocked();
    }
  }

  private void record(Long adminId, AdminAuditAction action, Notice notice, Instant publishedAt) {
    Map<String, Object> detail = new LinkedHashMap<>();
    detail.put("title", notice.getTitle());
    detail.put("publishedAt", publishedAt.toString());
    auditService.record(
        adminId, action, AdminAuditTarget.NOTICE, notice.getId().toString(), null, detail);
  }

  private Notice find(Long id) {
    return noticeRepository.findActiveById(id).orElseThrow(NoticeException::notFound);
  }

  private static PageRequest pageRequest(int page, int size) {
    return PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), MAX_PAGE_SIZE));
  }
}
