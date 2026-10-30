package com.jobis.api.notice;

import java.time.Instant;

/** @param publishAt 게시 시각. 비우거나 지난 시각이면 지금 게시하고, 미래면 예약한다. */
public record PublishNoticeRequest(Instant publishAt) {}
