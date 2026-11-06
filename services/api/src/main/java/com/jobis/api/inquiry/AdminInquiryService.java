package com.jobis.api.inquiry;

import com.jobis.api.admin.audit.AdminAuditAction;
import com.jobis.api.admin.audit.AdminAuditService;
import com.jobis.api.admin.audit.AdminAuditTarget;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.inquiry.AdminInquiryViews.AdminInquiryDetail;
import com.jobis.api.inquiry.AdminInquiryViews.AdminInquiryPage;
import com.jobis.api.inquiry.AdminInquiryViews.AdminInquirySummary;
import com.jobis.api.inquiry.InquiryViews.MessageResult;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** 관리자 문의 조회·답변·상태 변경 (WF-ADM-09, ADR-0073). 답변과 상태 변경은 감사 로그에 남긴다. */
@Service
public class AdminInquiryService {

  private static final int MAX_PAGE_SIZE = 50;
  /** 관리자가 직접 오갈 수 있는 상태. 답변 완료는 답변으로만, 종료는 사유와 함께 따로 처리한다. */
  private static final Set<InquiryStatus> WORKING =
      Set.of(InquiryStatus.RECEIVED, InquiryStatus.IN_PROGRESS);

  private final InquiryRepository inquiryRepository;
  private final InquiryMessageRepository messageRepository;
  private final InquiryAttachmentRepository attachmentRepository;
  private final MemberRepository memberRepository;
  private final InquiryService inquiryService;
  private final AdminAuditService auditService;
  private final InquiryAnswerNotifier answerNotifier;
  private final Clock clock;

  public AdminInquiryService(
      InquiryRepository inquiryRepository,
      InquiryMessageRepository messageRepository,
      InquiryAttachmentRepository attachmentRepository,
      MemberRepository memberRepository,
      InquiryService inquiryService,
      AdminAuditService auditService,
      InquiryAnswerNotifier answerNotifier,
      Clock clock) {
    this.inquiryRepository = inquiryRepository;
    this.messageRepository = messageRepository;
    this.attachmentRepository = attachmentRepository;
    this.memberRepository = memberRepository;
    this.inquiryService = inquiryService;
    this.auditService = auditService;
    this.answerNotifier = answerNotifier;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public AdminInquiryPage list(InquiryStatus status, InquiryType type, int page, int size) {
    PageRequest request =
        PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), MAX_PAGE_SIZE));
    Slice<Inquiry> slice = inquiryRepository.findForAdmin(status, type, request);
    return new AdminInquiryPage(
        slice.map(AdminInquirySummary::from).getContent(),
        request.getPageNumber(),
        request.getPageSize(),
        slice.hasNext());
  }

  @Transactional(readOnly = true)
  public AdminInquiryDetail detail(Long inquiryId) {
    Inquiry inquiry = find(inquiryId);
    List<InquiryMessage> messages = messageRepository.findByInquiryIdOrderByIdAsc(inquiryId);
    List<Long> adminIds =
        messages.stream()
            .filter(message -> message.getAuthorType() == InquiryAuthorType.ADMIN)
            .map(InquiryMessage::getAuthorMemberId)
            .distinct()
            .toList();
    Map<Long, String> nicknames =
        memberRepository.findAllById(adminIds).stream()
            .collect(Collectors.toMap(Member::getId, Member::getNickname));
    return AdminInquiryDetail.from(
        inquiry, messages, attachmentRepository.findMetaByInquiryId(inquiryId), nicknames);
  }

  @Transactional(readOnly = true)
  public InquiryAttachment attachment(Long inquiryId, Long attachmentId) {
    find(inquiryId);
    return attachmentRepository
        .findByIdAndInquiryId(attachmentId, inquiryId)
        .orElseThrow(InquiryException::notFound);
  }

  /**
   * 대화에 답변을 이어 쓴다. 감사 로그에는 본문 없이 글자 수와 첨부 수만 남긴다. 새로 저장한 답변이면 사용자에게 서비스 알림을 남기고, 답변 받을
   * 이메일을 적은 문의면 저장 뒤 안내 메일을 보낸다(재전송이면 다시 알리지 않는다).
   */
  public MessageResult answer(
      Long adminId, Long inquiryId, InquiryMessageRequest request, List<MultipartFile> files) {
    Inquiry inquiry = inquiryRepository.findById(inquiryId).orElseThrow(InquiryException::notFound);
    int attachmentCount = files == null ? 0 : files.size();
    return inquiryService.appendMessage(
        inquiry,
        InquiryAuthorType.ADMIN,
        adminId,
        request,
        files,
        (saved, message) -> {
          Map<String, Object> detail = new LinkedHashMap<>();
          detail.put("messageId", message.getId());
          detail.put("length", message.getBody().length());
          detail.put("attachments", attachmentCount);
          auditService.record(
              adminId,
              AdminAuditAction.INQUIRY_ANSWER,
              AdminAuditTarget.INQUIRY,
              saved.getId().toString(),
              null,
              detail);
          answerNotifier.answered(saved);
        });
  }

  /**
   * 접수 ⇄ 처리 중, 그리고 사유를 적은 종료. 종료된 문의는 되돌리지 않고, 답변 완료는 답변으로만 바뀐다. 같은 상태로 바꾸면 아무것도 하지 않는다.
   */
  @Transactional
  public AdminInquirySummary changeStatus(Long adminId, Long inquiryId, InquiryStatusRequest request) {
    Inquiry inquiry = find(inquiryId);
    InquiryStatus before = inquiry.getStatus();
    InquiryStatus next = request.status();
    if (before == next) {
      return AdminInquirySummary.from(inquiry);
    }
    if (inquiry.isClosed()) {
      throw new InquiryException(
          HttpStatus.CONFLICT, "INQUIRY_CLOSED", "종료된 문의는 상태를 바꿀 수 없습니다.");
    }
    if (next == InquiryStatus.ANSWERED) {
      throw InquiryException.invalidField("status", "답변 완료는 답변을 등록하면 바뀝니다.");
    }

    Instant now = clock.instant();
    String reason = request.reason() == null ? null : request.reason().strip();
    if (next == InquiryStatus.CLOSED) {
      if (reason == null || reason.isEmpty()) {
        throw InquiryException.invalidField("reason", "종료 사유를 입력해 주세요.");
      }
      inquiry.close(reason, now);
    } else if (WORKING.contains(before)) {
      inquiry.moveTo(next, now);
    } else {
      throw new InquiryException(
          HttpStatus.CONFLICT,
          "INVALID_STATUS_CHANGE",
          "답변 완료된 문의는 종료만 할 수 있습니다. 사용자가 추가로 물으면 접수로 돌아갑니다.");
    }

    Map<String, Object> change = new LinkedHashMap<>();
    change.put("before", before.name());
    change.put("after", next.name());
    auditService.record(
        adminId,
        AdminAuditAction.INQUIRY_STATUS,
        AdminAuditTarget.INQUIRY,
        inquiry.getId().toString(),
        next == InquiryStatus.CLOSED ? reason : null,
        Map.of("status", change));
    return AdminInquirySummary.from(inquiry);
  }

  private Inquiry find(Long inquiryId) {
    return inquiryRepository.findById(inquiryId).orElseThrow(InquiryException::notFound);
  }
}
