package com.jobis.api.admin.account;

import jakarta.validation.constraints.NotNull;

public record ChangeAdminLevelRequest(@NotNull(message = "권한은 필수입니다.") AdminLevel level) {}
