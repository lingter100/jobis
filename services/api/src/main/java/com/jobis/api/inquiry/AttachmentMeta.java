package com.jobis.api.inquiry;

/**
 * 첨부 목록 조회 결과. 파일 내용은 담지 않는다.
 *
 * @param messageId 대화 글 ID. 첫 문의의 첨부면 null
 */
public record AttachmentMeta(
    Long id, Long messageId, String originalName, String contentType, int sizeBytes) {}
