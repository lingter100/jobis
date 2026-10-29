package com.jobis.api.faq;

import com.jobis.api.faq.FaqViews.FaqItem;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 게시된 FAQ 조회. 로그인 없이 볼 수 있다. */
@RestController
@RequestMapping("/api/v1/faqs")
public class FaqController {

  private final FaqService faqService;

  public FaqController(FaqService faqService) {
    this.faqService = faqService;
  }

  @GetMapping
  List<FaqItem> list() {
    return faqService.published();
  }
}
