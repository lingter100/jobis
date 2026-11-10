package com.jobis.api.membership;

import com.jobis.api.coverletterai.CoverLetterAiException;
import com.jobis.api.coverletterai.CoverLetterAiInput;
import com.jobis.api.coverletterai.CoverLetterAiService;
import org.aopalliance.intercept.MethodInterceptor;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * 자소서 AI 요청에 등급별 하루 한도를 적용한다 (WF-MEM-01, ADR-0149).
 *
 * <p>{@link CoverLetterAiService}의 코드를 바꾸지 않고, 빈을 감싸 {@code generate(memberId, input, requestId)}
 * 호출 앞뒤에서 {@link AiUsageService}를 부른다. 순서는 하루 한도 검사 → 기존 1분 5건·동시 1건 제한과 AI 호출(원래
 * 메서드) → 결과를 받으면 complete, 예외면 cancel이다. 한도를 넘으면 원래 메서드를 부르지 않아 AI 서비스도 호출하지 않는다.
 * 단, 모델을 이미 호출한 뒤의 실패({@link CoverLetterAiException#modelCalled()}, 예: 분량 미달·출력 형식 오류)는 GMS 토큰을
 * 썼으므로 사용량으로 남긴다(S15P31B103-344).
 * {@code jobis.membership.ai-daily-limit-enabled=false}이면 등록하지 않는다(공용 테스트 설정).
 */
@Component
@ConditionalOnProperty(prefix = "jobis.membership", name = "ai-daily-limit-enabled", havingValue = "true")
public class CoverLetterAiDailyLimit implements BeanPostProcessor {
  private final ObjectProvider<AiUsageService> aiUsage;

  public CoverLetterAiDailyLimit(ObjectProvider<AiUsageService> aiUsage) {
    this.aiUsage = aiUsage;
  }

  @Override
  public Object postProcessAfterInitialization(Object bean, String beanName) {
    if (!(bean instanceof CoverLetterAiService)) return bean;
    ProxyFactory factory = new ProxyFactory(bean);
    factory.setProxyTargetClass(true);
    factory.addAdvice(limitGenerate());
    return factory.getProxy(bean.getClass().getClassLoader());
  }

  private MethodInterceptor limitGenerate() {
    return invocation -> {
      Object[] args = invocation.getArguments();
      if (!"generate".equals(invocation.getMethod().getName())
          || args.length != 3
          || !(args[0] instanceof Long memberId)
          || !(args[1] instanceof CoverLetterAiInput input)) {
        return invocation.proceed();
      }
      AiTaskType task = "revise".equals(input.mode()) ? AiTaskType.REVISION : AiTaskType.DRAFT;
      AiUsageService usage = aiUsage.getObject();
      AiUsageService.Ticket ticket = usage.acquire(memberId, task);
      Object result;
      try {
        result = invocation.proceed();
      } catch (Throwable failure) {
        if (failure instanceof CoverLetterAiException error && error.modelCalled()) {
          usage.complete(ticket);
        } else {
          usage.cancel(ticket);
        }
        throw failure;
      }
      usage.complete(ticket);
      return result;
    };
  }
}
