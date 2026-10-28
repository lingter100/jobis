package com.jobis.api.inquiry;

import com.jobis.api.inquiry.InquiryViews.InquiryReceipt;
import com.jobis.api.inquiry.InquiryViews.MyInquiryDetail;
import com.jobis.api.inquiry.InquiryViews.MyInquiryPage;
import com.jobis.api.inquiry.InquiryViews.MyInquirySummary;
import com.jobis.api.inquiry.InquiryViews.SubmitResult;
import java.io.IOException;
import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

/** 문의 접수와 본인 문의 조회 (WF-SUP-02~04, WF-JOB-09). */
@Service
public class InquiryService {

  private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
  private static final DateTimeFormatter DAY = DateTimeFormatter.BASIC_ISO_DATE;
  private static final int MAX_PAGE_SIZE = 50;
  /** 같은 날 동시 접수로 번호가 겹치면 새 번호로 다시 시도한다. */
  private static final int MAX_NUMBER_ATTEMPTS = 5;

  private final InquiryRepository inquiryRepository;
  private final InquiryAttachmentRepository attachmentRepository;
  private final TransactionTemplate transactionTemplate;
  private final Clock clock;

  public InquiryService(
      InquiryRepository inquiryRepository,
      InquiryAttachmentRepository attachmentRepository,
      TransactionTemplate transactionTemplate,
      Clock clock) {
    this.inquiryRepository = inquiryRepository;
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
    List<Image> images = images(files);
    String content = request.content().strip();
    String replyEmail = request.replyEmail().strip();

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
                  for (Image image : images) {
                    attachmentRepository.save(
                        new InquiryAttachment(
                            inquiry.getId(), image.content(), image.name(), image.type(), now));
                  }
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
    return MyInquiryDetail.from(inquiry, attachmentRepository.findMetaByInquiryId(inquiryId));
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

  private Optional<SubmitResult> existing(Long memberId, String requestId) {
    return inquiryRepository
        .findByMemberIdAndClientRequestId(memberId, requestId)
        .map(inquiry -> new SubmitResult(InquiryReceipt.from(inquiry), false));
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

  private List<Image> images(List<MultipartFile> files) {
    List<MultipartFile> selected = files == null ? List.of() : files;
    if (selected.size() > InquiryImages.MAX_COUNT) {
      throw InquiryException.invalidField("attachments", "첨부는 3개까지 올릴 수 있습니다.");
    }
    List<Image> images = new ArrayList<>(selected.size());
    for (MultipartFile file : selected) {
      if (file.isEmpty()) {
        throw InquiryException.invalidField("attachments", "빈 파일은 올릴 수 없습니다.");
      }
      if (file.getSize() > InquiryImages.MAX_BYTES) {
        throw tooLarge();
      }
      byte[] content;
      try {
        content = file.getBytes();
      } catch (IOException exception) {
        throw InquiryException.invalidField("attachments", "첨부 파일을 읽지 못했습니다.");
      }
      if (content.length > InquiryImages.MAX_BYTES) {
        throw tooLarge();
      }
      String type =
          InquiryImages.detectContentType(content)
              .orElseThrow(
                  () ->
                      new InquiryException(
                          HttpStatus.BAD_REQUEST,
                          "UNSUPPORTED_ATTACHMENT_TYPE",
                          "PNG·JPEG·GIF·WebP 이미지만 올릴 수 있습니다.",
                          Map.of("attachments", "PNG·JPEG·GIF·WebP 이미지만 올릴 수 있습니다.")));
      images.add(new Image(content, InquiryImages.safeName(file.getOriginalFilename()), type));
    }
    return images;
  }

  private static InquiryException tooLarge() {
    return new InquiryException(
        HttpStatus.BAD_REQUEST, "ATTACHMENT_TOO_LARGE", "첨부 파일은 각 5MB 이하여야 합니다.");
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

  private record Image(byte[] content, String name, String type) {}
}
