package com.jobis.api.membership;

import com.jobis.api.common.api.ApiError;
import com.jobis.api.coverletterai.CoverLetterAiController;
import java.util.Map;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * 자소서 AI의 하루 한도 초과를 429로 돌려준다 (docs/contracts/cover-letter-ai.md). 서버 문구를 그대로 보여 주는 기존 화면이
 * 한도·초기화 시각을 안내할 수 있도록 message에 담는다. 실패가 아니므로 오류 ID(requestId)는 주지 않는다.
 */
@RestControllerAdvice(assignableTypes = CoverLetterAiController.class)
@Order(Ordered.HIGHEST_PRECEDENCE)
public class CoverLetterAiDailyLimitErrors {

  @ExceptionHandler(AiDailyLimitExceededException.class)
  ResponseEntity<ApiError> dailyLimit(AiDailyLimitExceededException error) {
    return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
        .cacheControl(CacheControl.noStore())
        .body(
            ApiError.of(
                "AI_DAILY_LIMIT_EXCEEDED",
                error.getMessage(),
                Map.of(
                    "taskType", error.taskType().name(),
                    "limit", String.valueOf(error.limit()),
                    "plan", error.plan().name(),
                    "resetsAt", error.resetsAt().toString())));
  }
}
