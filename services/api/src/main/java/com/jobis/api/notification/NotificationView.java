package com.jobis.api.notification;

import java.time.Instant;

public record NotificationView(
    String id,
    String type,
    String title,
    String message,
    Instant createdAt,
    Instant readAt,
    String postingId,
    String targetStatus,
    Long inquiryId) {}
