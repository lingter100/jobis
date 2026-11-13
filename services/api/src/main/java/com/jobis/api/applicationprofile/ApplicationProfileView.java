package com.jobis.api.applicationprofile;

import java.time.Instant;
import java.util.List;

public record ApplicationProfileView(String ownerId, long revision, List<ApplicationProfileInput.Row> rows,
    Instant updatedAt) {}
