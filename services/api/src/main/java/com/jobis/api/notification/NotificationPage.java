package com.jobis.api.notification;

import java.util.List;

public record NotificationPage(List<NotificationView> items, long unreadCount, long total) {}
