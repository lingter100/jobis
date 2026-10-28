package com.jobis.api.inquiry;

/** 첨부 목록 항목. 파일 내용은 담지 않는다. */
public record AttachmentMeta(Long id, String originalName, String contentType, int sizeBytes) {}
