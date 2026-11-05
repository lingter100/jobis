package com.jobis.api.inquiry;

import com.jobis.api.inquiry.InquiryImages.Image;
import com.jobis.api.inquiry.InquiryViews.InquiryReceipt;
import com.jobis.api.inquiry.InquiryViews.MessageResult;
import com.jobis.api.inquiry.InquiryViews.MessageView;
import com.jobis.api.inquiry.InquiryViews.MyInquiryDetail;
import com.jobis.api.inquiry.InquiryViews.MyInquiryPage;
import com.jobis.api.inquiry.InquiryViews.MyInquirySummary;
import com.jobis.api.inquiry.InquiryViews.SubmitResult;
import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Optional;
import java.util.function.BiConsumer;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

/** 문의 접수·추가 질문과 본인 문의 조회 (WF-SUP-02~04, WF-JOB-09, ADR-0073). */
@Service
public class InquiryService {

  private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
  private static final DateTimeFormatter DAY = DateTimeFormatter.BASIC_ISO_DATE;
  private static final int MAX_PAGE_SIZE = 50;
  /** 같은 날 동시 접수로 번호가 겹치면 새 번호로 다시 시도한다. */
  private static final int MAX_NUMBER_ATTEMPTS = 5;

  private final InquiryRepository inquiryRepository;
  private final InquiryMessageRepository messageRepository;
  private final InquiryAttachmentRepository attachmentRepository;
  private final TransactionTemplate transactionTemplate;
  private final Clock clock;

  public InquiryService(
      InquiryRepository inquiryRepository,
      InquiryMessageRepository messageRepository,
      InquiryAttachmentRepository attachmentRepository,
      TransactionTemplate transactionTemplate,
      Clock clock) {
    this.inquiryRepository = inquiryRepository;
    this.messageRepository = messageRepository;
    this.attachmentRepository = attachmentRepository;
    this.transactionTemplate = transactionTemplate;
    this.clock = clock;
  }

  /**
   * 문의를 접수한다. 같은 회원이 같은 요청 ID로 다시 보내면 새로 만들지 않고 처음 결과를 돌려준다. 동시에 두 번 들어와 고유 제약에 걸린 경우도
   * 같다.
   */
  public SubmitResult submit(Long memberId, InquiryRequest request, List<MultipartFile> files) {
    String requestId = request.clientRequestId().toLowerCase();
    Optional<SubmitResult> replay = existing(memberId, requestId);
    if (replay.isPresent()) return replay.get();

    Posting posting = posting(request);
    List<Image> images = InquiryImages.prepare(files);
    String content = request.content().strip();
    // 답변 받을 이메일은 선택이다. 적으면 답변 등록 안내 메일만 보낸다.
    String replyEmail =
        request.replyEmail() == null || request.replyEmail().isBlank()
            ? null
            : request.replyEmail().strip();

    for (int attempt = 1; ; attempt++) {
      try {
        Inquiry saved =
            transactionTemplate.execute(
                status -> {
                  Instant now = clock.instant();
                  Inquiry inquiry =
                      inquiryRepository.saveAndFlush(
                          new Inquiry(
                              nextInquiryNo(now),
                              memberId,
                              requestId,
                              request.type(),
                              content,
                              replyEmail,
                              posting.id(),
                              posting.url(),
                              now));
                  saveAttachments(inquiry.getId(), null, images, now);
                  return inquiry;
                });
        return new SubmitResult(InquiryReceipt.from(saved), true);
      } catch (DataIntegrityViolationException conflict) {
        replay = existing(memberId, requestId);
        if (replay.isPresent()) return replay.get();
        if (attempt >= MAX_NUMBER_ATTEMPTS) {
          throw new InquiryException(
              HttpStatus.CONFLICT, "INQUIRY_BUSY", "접수가 몰리고 있어요. 잠시 후 다시 보내 주세요.");
        }
      }
    }
  }

  /**
   * 사용자가 본인 문의에 이어서 묻는다. 접수로 되돌려 관리자 목록에 다시 올라오게 한다. 종료된 문의에는 쓸 수 없다. 같은 요청 ID의 재전송은
   * 처음 글을 돌려준다.
   */
  public MessageResult followUp(
      Long memberId, Long inquiryId, InquiryMessageRequest request, List<MultipartFile> files) {
    Inquiry owned =
        inquiryRepository
            .findByIdAndMemberId(inquiryId, memberId)
            .orElseThrow(InquiryException::notFound);
    return appendMessage(
        owned, InquiryAuthorType.USER, memberId, request, files, (inquiry, message) -> {});
  }

  /**
   * 대화 글을 저장한다. 사용자 추가 질문과 관리자 답변이 같은 규칙(종료 거부·첨부 한도·재전송 처리)을 쓴다. 사용자 글은 문의를 접수로,
   * 관리자 글은 답변 완료로 바꾼다.
   *
   * @param afterSave 새로 저장했을 때만 같은 트랜잭션에서 실행한다(관리자 답변의 감사 로그). 재전송이면 실행하지 않는다
   */
  MessageResult appendMessage(
      Inquiry inquiry,
      InquiryAuthorType authorType,
      Long authorId,
      InquiryMessageRequest request,
      List<MultipartFile> files,
      BiConsumer<Inquiry, InquiryMessage> afterSave) {
    String requestId = request.clientRequestId().toLowerCase();
    Optional<MessageResult> replay = existingMessage(inquiry.getId(), requestId);
    if (replay.isPresent()) return replay.get();
    if (inquiry.isClosed()) throw closed();

    List<Image> images = InquiryImages.prepare(files);
    String body = request.body().strip();
    try {
      MessageView saved =
          transactionTemplate.execute(
              status -> {
                Instant now = clock.instant();
                // 다른 요청이 그사이 종료했을 수 있어 같은 트랜잭션에서 다시 확인한다.
                Inquiry current =
                    inquiryRepository.findById(inquiry.getId()).orElseThrow(InquiryException::notFound);
                if (current.isClosed()) throw closed();
                InquiryImages.checkInquiryTotal(
                    attachmentRepository.countByInquiryId(current.getId()), images.size());
                InquiryMessage message =
                    messageRepository.saveAndFlush(
                        new InquiryMessage(
                            current.getId(), authorType, authorId, body, requestId, now));
                saveAttachments(current.getId(), message.getId(), images, now);
                if (authorType == InquiryAuthorType.USER) {
                  current.receiveFollowUp(now);
                } else {
                  current.answer(now);
                }
                afterSave.accept(current, message);
                return MessageView.from(
                    message, attachmentRepository.findMetaByInquiryId(current.getId()));
              });
      return new MessageResult(saved, true);
    } catch (DataIntegrityViolationException conflict) {
      return existingMessage(inquiry.getId(), requestId).orElseThrow(() -> conflict);
    }
  }

  @Transactional(readOnly = true)
  public MyInquiryPage mine(Long memberId, int page, int size) {
    PageRequest request =
        PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), MAX_PAGE_SIZE));
    Slice<Inquiry> slice = inquiryRepository.findByMemberIdOrderByIdDesc(memberId, request);
    return new MyInquiryPage(
        slice.map(MyInquirySummary::from).getContent(),
        request.getPageNumber(),
        request.getPageSize(),
        slice.hasNext());
  }

  @Transactional(readOnly = true)
  public MyInquiryDetail detail(Long memberId, Long inquiryId) {
    Inquiry inquiry =
        inquiryRepository
            .findByIdAndMemberId(inquiryId, memberId)
            .orElseThrow(InquiryException::notFound);
    return MyInquiryDetail.from(
        inquiry,
        messageRepository.findByInquiryIdOrderByIdAsc(inquiryId),
        attachmentRepository.findMetaByInquiryId(inquiryId));
  }

  @Transactional(readOnly = true)
  public InquiryAttachment attachment(Long memberId, Long inquiryId, Long attachmentId) {
    inquiryRepository
        .findByIdAndMemberId(inquiryId, memberId)
        .orElseThrow(InquiryException::notFound);
    return attachmentRepository
        .findByIdAndInquiryId(attachmentId, inquiryId)
        .orElseThrow(InquiryException::notFound);
  }

  private void saveAttachments(Long inquiryId, Long messageId, List<Image> images, Instant now) {
    for (Image image : images) {
      attachmentRepository.save(
          new InquiryAttachment(
              inquiryId, messageId, image.content(), image.name(), image.type(), now));
    }
  }

  private Optional<SubmitResult> existing(Long memberId, String requestId) {
    return inquiryRepository
        .findByMemberIdAndClientRequestId(memberId, requestId)
        .map(inquiry -> new SubmitResult(InquiryReceipt.from(inquiry), false));
  }

  private Optional<MessageResult> existingMessage(Long inquiryId, String requestId) {
    return messageRepository
        .findByInquiryIdAndClientRequestId(inquiryId, requestId)
        .map(
            message ->
                new MessageResult(
                    MessageView.from(message, attachmentRepository.findMetaByInquiryId(inquiryId)),
                    false));
  }

  private static InquiryException closed() {
    return new InquiryException(
        HttpStatus.CONFLICT, "INQUIRY_CLOSED", "종료된 문의에는 더 쓸 수 없어요. 새 문의로 보내 주세요.");
  }

  /** INQ-YYYYMMDD-NNNN. 날짜는 한국 시간, 번호는 그날 접수 순서다. */
  private String nextInquiryNo(Instant now) {
    String prefix = "INQ-" + LocalDate.ofInstant(now, KOREA).format(DAY) + "-";
    String last = inquiryRepository.findLastInquiryNo(prefix + "%");
    int next = last == null ? 1 : Integer.parseInt(last.substring(prefix.length())) + 1;
    return prefix + String.format("%04d", next);
  }

  /** 공고 정보는 채용공고 문의(공고 오류 신고)에만 받는다. */
  private Posting posting(InquiryRequest request) {
    String id = blankToNull(request.postingId());
    String url = blankToNull(request.postingUrl());
    if (request.type() != InquiryType.JOB_POSTING && (id != null || url != null)) {
      throw InquiryException.invalidField("postingId", "공고 정보는 채용공고 문의에만 넣을 수 있습니다.");
    }
    if (url != null && !isHttpUrl(url)) {
      throw InquiryException.invalidField("postingUrl", "공고 주소는 http 또는 https 주소여야 합니다.");
    }
    return new Posting(id, url);
  }

  private static boolean isHttpUrl(String value) {
    try {
      URI uri = URI.create(value);
      return ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))
          && uri.getHost() != null;
    } catch (IllegalArgumentException exception) {
      return false;
    }
  }

  private static String blankToNull(String value) {
    return value == null || value.isBlank() ? null : value.strip();
  }

  private record Posting(String id, String url) {}
}
