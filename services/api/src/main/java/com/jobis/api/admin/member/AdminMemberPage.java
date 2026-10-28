package com.jobis.api.admin.member;

import java.util.List;

public record AdminMemberPage(List<AdminMemberView> items, int page, int size, boolean hasNext) {}
