package com.jobis.api.coverletterai;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

/** 멤버십 하루 한도가 사용량으로 셀 실패를 구분한다 (S15P31B103-344). */
class CoverLetterAiExceptionModelCalledTest {

  @Test
  void failuresAfterModelResponseAreCounted() {
    for (CoverLetterAiException error :
        List.of(
            CoverLetterAiException.invalidOutput(),
            CoverLetterAiException.lengthTargetNotMet(),
            CoverLetterAiException.jobContextNotMet(),
            CoverLetterAiException.outputTruncated(),
            CoverLetterAiException.schemaMismatch(),
            CoverLetterAiException.contentFiltered())) {
      assertThat(error.modelCalled()).as(error.code()).isTrue();
    }
  }

  @Test
  void failuresBeforeOrWithoutCertainModelCallAreNotCounted() {
    for (CoverLetterAiException error :
        List.of(
            CoverLetterAiException.notConfigured(),
            CoverLetterAiException.unavailable(),
            CoverLetterAiException.rateLimited(),
            CoverLetterAiException.providerRejected(),
            CoverLetterAiException.invalidRequest(),
            CoverLetterAiException.internalError())) {
      assertThat(error.modelCalled()).as(error.code()).isFalse();
    }
  }
}
