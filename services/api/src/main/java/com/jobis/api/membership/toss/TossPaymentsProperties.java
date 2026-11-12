package com.jobis.api.membership.toss;

import java.net.URI;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 토스페이먼츠 결제위젯(주문서형) 테스트 키 설정 (ADR-0149).
 *
 * <p>결제위젯 키는 클라이언트 키 {@code test_gck_}와 시크릿 키 {@code test_gsk_}가 한 세트다. 운영 키({@code live_})나 API
 * 개별 연동 키({@code test_ck_}·{@code test_sk_})가 들어오면 서버 시작을 거부한다. 두 키가 모두 비어 있으면 결제만 끄고
 * 나머지 기능은 그대로 동작한다. 시크릿 키는 이 서버에만 두고 응답·로그에 남기지 않는다.
 *
 * @param secretKey 결제위젯 시크릿 키. 승인·조회 API의 Basic 인증에 쓴다
 * @param clientKey 결제위젯 클라이언트 키. 주문 생성 응답으로 웹에 준다(공개 값)
 * @param baseUrl 토스페이먼츠 API 주소
 * @param connectTimeout 연결 제한 시간
 * @param confirmTimeout 승인 API 응답 제한 시간
 * @param lookupTimeout 결제 조회 API 응답 제한 시간
 */
@ConfigurationProperties("jobis.toss-payments")
public record TossPaymentsProperties(
    String secretKey,
    String clientKey,
    URI baseUrl,
    Duration connectTimeout,
    Duration confirmTimeout,
    Duration lookupTimeout) {

  static final String SECRET_KEY_PREFIX = "test_gsk_";
  static final String CLIENT_KEY_PREFIX = "test_gck_";

  public TossPaymentsProperties {
    secretKey = secretKey == null ? "" : secretKey.strip();
    clientKey = clientKey == null ? "" : clientKey.strip();
    baseUrl = baseUrl == null ? URI.create("https://api.tosspayments.com") : baseUrl;
    connectTimeout = connectTimeout == null ? Duration.ofSeconds(5) : connectTimeout;
    confirmTimeout = confirmTimeout == null ? Duration.ofSeconds(60) : confirmTimeout;
    lookupTimeout = lookupTimeout == null ? Duration.ofSeconds(10) : lookupTimeout;
    if (secretKey.isEmpty() != clientKey.isEmpty()) {
      throw new IllegalArgumentException(
          "토스페이먼츠 시크릿 키와 클라이언트 키는 한 세트로 함께 설정해야 합니다.");
    }
    if (!secretKey.isEmpty()
        && (!secretKey.startsWith(SECRET_KEY_PREFIX) || !clientKey.startsWith(CLIENT_KEY_PREFIX))) {
      // 키 값은 예외 문구에 넣지 않는다.
      throw new IllegalArgumentException(
          "토스페이먼츠는 결제위젯 테스트 키(test_gsk_·test_gck_)만 사용할 수 있습니다 (ADR-0149).");
    }
  }

  /** 두 키가 설정되어 테스트 결제를 받을 수 있는지. */
  public boolean configured() {
    return !secretKey.isEmpty();
  }

  /** 시크릿 키가 로그나 오류 문구에 찍히지 않게 가린다. */
  @Override
  public String toString() {
    return "TossPaymentsProperties[configured="
        + configured()
        + ", baseUrl="
        + baseUrl
        + ", connectTimeout="
        + connectTimeout
        + ", confirmTimeout="
        + confirmTimeout
        + ", lookupTimeout="
        + lookupTimeout
        + "]";
  }
}
