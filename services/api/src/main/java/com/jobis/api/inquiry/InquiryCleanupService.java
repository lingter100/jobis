package com.jobis.api.inquiry;

import java.time.Instant;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 답변 후 무응답 문의의 자동 종료와 보관 기간이 지난 문의 삭제 (ADR-0073). 시스템 동작이라 감사 로그 대신 건수만 돌려준다.
 */
@Service
public class InquiryCleanupService {

  static final String AUTO_CLOSE_REASON = "자동 종료";
  static final String WITHDRAWN_CLOSE_REASON = "회원 탈퇴";

  private final InquiryRepository inquiryRepository;
  private final InquiryMessageRepository messageRepository;
  private final InquiryAttachmentRepository attachmentRepository;
  private final InquiryProperties properties;
  private final InquiryAnswerNotifier answerNotifier;

  public InquiryCleanupService(
      InquiryRepository inquiryRepository,
      InquiryMessageRepository messageRepository,
      InquiryAttachmentRepository attachmentRepository,
      InquiryProperties properties,
      InquiryAnswerNotifier answerNotifier) {
    this.inquiryRepository = inquiryRepository;
    this.messageRepository = messageRepository;
    this.attachmentRepository = attachmentRepository;
    this.properties = properties;
    this.answerNotifier = answerNotifier;
  }

  /**
   * @param withdrawnClosed 탈퇴 회원의 미종료 문의를 종료한 수. 이 문의들도 보관 기간(30일) 뒤 지워진다
   */
  public record Result(int autoClosed, int deleted, int withdrawnClosed) {}

  /**
   * 기준 시각을 받아 테스트에서 날짜를 정해 확인할 수 있게 한다. 종료된 문의는 추가 질문·답변·상태 변경을 받지 않으므로 종료 시각이 곧 마지막
   * 수정 시각이다. 삭제는 종료 시각 기준이다 (ADR-0073).
   */
  @Transactional
  public Result run(Instant now) {
    List<Long> expired = inquiryRepository.findIdsClosedBefore(now.minus(properties.retention()));
    if (!expired.isEmpty()) {
      // 첨부·대화가 문의를 참조하므로 자식부터 지운다.
      attachmentRepository.deleteByInquiryIds(expired);
      messageRepository.deleteByInquiryIds(expired);
      inquiryRepository.deleteAllByIdInBatch(expired);
      answerNotifier.deleteForInquiries(expired);
    }

    List<Inquiry> idle =
        inquiryRepository.findAnsweredBefore(now.minus(properties.autoCloseAfter()));
    idle.forEach(inquiry -> inquiry.close(AUTO_CLOSE_REASON, now));

    // 탈퇴해도 바로 지우지 않고, 다른 문의와 같이 종료 후 보관 기간을 둔다. 답변 전 문의는 자동 종료 조건에
    // 걸리지 않아 그대로 두면 계속 남으므로 여기서 종료한다.
    List<Inquiry> withdrawn = inquiryRepository.findOpenOfWithdrawnMembers();
    withdrawn.forEach(inquiry -> inquiry.close(WITHDRAWN_CLOSE_REASON, now));
    return new Result(idle.size(), expired.size(), withdrawn.size());
  }
}
