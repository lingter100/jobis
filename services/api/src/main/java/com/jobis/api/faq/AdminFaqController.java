package com.jobis.api.faq;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.faq.FaqViews.AdminFaqItem;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 관리자 FAQ 편집. 관리자 역할 검사는 보안 설정의 /api/v1/admin/** 규칙이 한다. */
@RestController
@RequestMapping("/api/v1/admin/faqs")
public class AdminFaqController {

  private final FaqService faqService;

  public AdminFaqController(FaqService faqService) {
    this.faqService = faqService;
  }

  @GetMapping
  List<AdminFaqItem> list() {
    return faqService.all();
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  AdminFaqItem create(
      @AuthenticationPrincipal AuthenticatedMember admin, @Valid @RequestBody FaqRequest request) {
    return faqService.create(admin.id(), request);
  }

  /** "order"는 숫자 id가 아니라서 아래 {faqId} 경로와 겹치지 않는다. */
  @PutMapping("/order")
  List<AdminFaqItem> reorder(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @Valid @RequestBody FaqOrderRequest request) {
    return faqService.reorder(admin.id(), request);
  }

  @PutMapping("/{faqId}")
  AdminFaqItem update(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long faqId,
      @Valid @RequestBody FaqRequest request) {
    return faqService.update(admin.id(), faqId, request);
  }
}
