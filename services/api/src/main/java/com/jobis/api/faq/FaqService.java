package com.jobis.api.faq;

import com.jobis.api.admin.audit.AdminAuditAction;
import com.jobis.api.admin.audit.AdminAuditService;
import com.jobis.api.admin.audit.AdminAuditTarget;
import com.jobis.api.faq.FaqViews.AdminFaqItem;
import com.jobis.api.faq.FaqViews.FaqItem;
import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** FAQ 조회와 관리자 편집 (WF-ADM-10, WF-SUP-01). 모든 편집은 감사 로그 FAQ_EDIT로 남긴다. */
@Service
public class FaqService {

  /** 분류 순서 → 분류 안 표시 순서 → 먼저 만든 항목 */
  private static final Comparator<Faq> DISPLAY_ORDER =
      Comparator.comparing(Faq::getCategory)
          .thenComparingInt(Faq::getSortOrder)
          .thenComparing(Faq::getId);

  private final FaqRepository faqRepository;
  private final AdminAuditService auditService;
  private final Clock clock;

  public FaqService(FaqRepository faqRepository, AdminAuditService auditService, Clock clock) {
    this.faqRepository = faqRepository;
    this.auditService = auditService;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public List<FaqItem> published() {
    return faqRepository.findByPublishedTrue().stream()
        .sorted(DISPLAY_ORDER)
        .map(FaqItem::from)
        .toList();
  }

  @Transactional(readOnly = true)
  public List<AdminFaqItem> all() {
    return faqRepository.findAll().stream().sorted(DISPLAY_ORDER).map(AdminFaqItem::from).toList();
  }

  @Transactional
  public AdminFaqItem create(Long adminId, FaqRequest request) {
    Faq faq =
        faqRepository.save(
            new Faq(
                request.category(),
                request.question().trim(),
                request.answer().trim(),
                request.published(),
                nextOrder(request.category()),
                adminId,
                clock.instant()));
    Map<String, Object> created = new LinkedHashMap<>();
    created.put("category", faq.getCategory().name());
    created.put("question", faq.getQuestion());
    created.put("published", faq.isPublished());
    record(adminId, faq.getId().toString(), Map.of("created", created));
    return AdminFaqItem.from(faq);
  }

  /** 분류를 바꾸면 새 분류의 맨 뒤로 옮긴다. 바뀐 값이 없으면 감사 로그를 남기지 않는다. */
  @Transactional
  public AdminFaqItem update(Long adminId, Long id, FaqRequest request) {
    Faq faq = faqRepository.findById(id).orElseThrow(FaqException::notFound);
    String question = request.question().trim();
    String answer = request.answer().trim();

    Map<String, Object> changes = new LinkedHashMap<>();
    if (faq.getCategory() != request.category()) {
      changes.put("category", change(faq.getCategory().name(), request.category().name()));
    }
    if (!faq.getQuestion().equals(question)) {
      changes.put("question", change(faq.getQuestion(), question));
    }
    // 답변은 길 수 있어 감사 로그에는 바뀌었다는 사실만 남긴다.
    if (!faq.getAnswer().equals(answer)) {
      changes.put("answer", "changed");
    }
    if (faq.isPublished() != request.published()) {
      changes.put("published", change(faq.isPublished(), request.published()));
    }
    if (changes.isEmpty()) {
      return AdminFaqItem.from(faq);
    }

    Instant now = clock.instant();
    boolean categoryChanged = faq.getCategory() != request.category();
    faq.edit(request.category(), question, answer, request.published(), now);
    if (categoryChanged) {
      faq.moveTo(nextOrder(request.category()), now);
    }
    record(adminId, faq.getId().toString(), changes);
    return AdminFaqItem.from(faq);
  }

  /** 분류 안의 FAQ 전체를 받은 순서대로 1부터 다시 매긴다. 빠지거나 섞인 id가 있으면 거부한다. */
  @Transactional
  public List<AdminFaqItem> reorder(Long adminId, FaqOrderRequest request) {
    List<Faq> current = faqRepository.findByCategoryOrderBySortOrderAscIdAsc(request.category());
    List<Long> before = current.stream().map(Faq::getId).toList();
    if (request.ids().size() != before.size()
        || !new HashSet<>(request.ids()).equals(new HashSet<>(before))) {
      throw new FaqException(
          HttpStatus.BAD_REQUEST,
          "FAQ_ORDER_MISMATCH",
          "분류에 속한 FAQ를 빠짐없이 한 번씩 보내 주세요.");
    }

    if (!before.equals(request.ids())) {
      Map<Long, Faq> byId =
          current.stream().collect(Collectors.toMap(Faq::getId, Function.identity()));
      Instant now = clock.instant();
      for (int index = 0; index < request.ids().size(); index++) {
        byId.get(request.ids().get(index)).moveTo((short) (index + 1), now);
      }
      Map<String, Object> detail = new LinkedHashMap<>();
      detail.put("order", change(before, request.ids()));
      record(adminId, request.category().name(), detail);
    }
    return faqRepository.findByCategoryOrderBySortOrderAscIdAsc(request.category()).stream()
        .map(AdminFaqItem::from)
        .toList();
  }

  private short nextOrder(FaqCategory category) {
    Short max = faqRepository.findMaxSortOrder(category);
    return (short) (Objects.requireNonNullElse(max, (short) 0) + 1);
  }

  private void record(Long adminId, String targetId, Map<String, Object> detail) {
    auditService.record(
        adminId, AdminAuditAction.FAQ_EDIT, AdminAuditTarget.FAQ, targetId, null, detail);
  }

  private static Map<String, Object> change(Object before, Object after) {
    Map<String, Object> value = new LinkedHashMap<>();
    value.put("before", before);
    value.put("after", after);
    return value;
  }
}
