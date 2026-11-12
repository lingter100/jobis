package com.jobis.api.notification;

import java.time.Instant;

/**
 * 알림 항목. postingId·targetStatus는 공고 알림, inquiryId는 문의 답변 알림, postId는 커뮤니티 댓글 알림(S15P31B103-291)에만 있다.
 * 커뮤니티 댓글 알림의 targetStatus는 글이 보이면 AVAILABLE, 관리자 숨김·작성자 삭제면 DELETED다.
 */
public record NotificationView(
    String id,
    String type,
    String title,
    String message,
    Instant createdAt,
    Instant readAt,
    String postingId,
    String targetStatus,
    Long inquiryId,
    Long postId) {}
