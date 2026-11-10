package com.jobis.api.membership.toss;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

/** 실제 토스를 부르지 않고 로컬 서버로 요청 형식과 응답 분류를 확인한다. 키는 합성 값이다. */
class HttpTossPaymentsClientTest {
  private static final String SECRET = "test_gsk_synthetic_secret";
  private static final String ORDER_ID = "3f0c2a8e-6b5d-4c1e-9a7f-1d2e3b4c5a6f";
  private static final String DONE =
      """
      {"paymentKey":"tgen_synthetic","orderId":"%s","status":"DONE","totalAmount":4900,
       "method":"간편결제","approvedAt":"2026-11-10T12:00:01+09:00","failure":null}
      """
          .formatted(ORDER_ID);

  private HttpServer server;
  private int status;
  private String response;
  private String method;
  private String path;
  private String authorization;
  private String idempotencyKey;
  private String requestBody;

  @BeforeEach
  void setup() throws Exception {
    status = 200;
    response = DONE;
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/payments",
        exchange -> {
          method = exchange.getRequestMethod();
          path = exchange.getRequestURI().getRawPath();
          authorization = exchange.getRequestHeaders().getFirst("Authorization");
          idempotencyKey = exchange.getRequestHeaders().getFirst("Idempotency-Key");
          requestBody = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(status, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
  }

  @AfterEach
  void stop() {
    server.stop(0);
  }

  @Test
  void confirmSendsBasicSecretKeyIdempotencyKeyAndBody() {
    TossPayment payment = client().confirm("tgen_synthetic", ORDER_ID, 4900, "idem-1");

    assertThat(method).isEqualTo("POST");
    assertThat(path).isEqualTo("/v1/payments/confirm");
    assertThat(authorization)
        .isEqualTo(
            "Basic "
                + Base64.getEncoder()
                    .encodeToString((SECRET + ":").getBytes(StandardCharsets.UTF_8)));
    assertThat(idempotencyKey).isEqualTo("idem-1");
    assertThat(requestBody)
        .contains("\"paymentKey\":\"tgen_synthetic\"", "\"orderId\":\"" + ORDER_ID + "\"")
        .contains("\"amount\":4900");
    assertThat(payment.done()).isTrue();
    assertThat(payment.totalAmount()).isEqualTo(4900);
    assertThat(payment.method()).isEqualTo("간편결제");
    assertThat(payment.approvedAt()).isEqualTo(Instant.parse("2026-11-10T03:00:01Z"));
  }

  @Test
  void lookupUsesPaymentKeyPath() {
    client().lookup("tgen_synthetic");

    assertThat(method).isEqualTo("GET");
    assertThat(path).isEqualTo("/v1/payments/tgen_synthetic");
    assertThat(idempotencyKey).isNull();
  }

  @Test
  void cancelSendsFullCancelWithRefundableAmountAndReadsCanceledAt() {
    response =
        """
        {"paymentKey":"tgen_synthetic","orderId":"%s","status":"CANCELED","totalAmount":4900,
         "method":"간편결제","approvedAt":"2026-11-10T12:00:01+09:00",
         "cancels":[{"cancelAmount":4900,"cancelReason":"회원 요청 환불",
                     "canceledAt":"2026-11-11T09:30:00+09:00","cancelStatus":"DONE"}]}
        """
            .formatted(ORDER_ID);

    TossPayment payment = client().cancel("tgen_synthetic", "회원 요청 환불", 4900, "idem-cancel");

    assertThat(method).isEqualTo("POST");
    assertThat(path).isEqualTo("/v1/payments/tgen_synthetic/cancel");
    assertThat(idempotencyKey).isEqualTo("idem-cancel");
    assertThat(requestBody)
        .contains("\"cancelReason\":\"회원 요청 환불\"", "\"refundableAmount\":4900")
        .doesNotContain("cancelAmount");
    assertThat(payment.canceled()).isTrue();
    assertThat(payment.canceledAt()).isEqualTo(Instant.parse("2026-11-11T00:30:00Z"));
  }

  @Test
  void cancelRejectionAndAlreadyCanceledAreClassified() {
    status = 403;
    response = "{\"code\":\"NOT_CANCELABLE_PAYMENT\",\"message\":\"취소 할 수 없는 결제 입니다.\"}";
    assertThatThrownBy(() -> client().cancel("tgen_synthetic", "사유", 4900, "idem"))
        .isInstanceOf(TossPaymentsException.Rejected.class);

    for (String[] item :
        new String[][] {
          {"400", "ALREADY_CANCELED_PAYMENT"},
          {"403", "FORBIDDEN_CONSECUTIVE_REQUEST"},
          {"500", "FAILED_REFUND_PROCESS"}
        }) {
      status = Integer.parseInt(item[0]);
      response = "{\"code\":\"" + item[1] + "\",\"message\":\"합성 오류\"}";
      assertThatThrownBy(() -> client().cancel("tgen_synthetic", "사유", 4900, "idem"))
          .isInstanceOf(TossPaymentsException.Unknown.class);
    }
  }

  @Test
  void cardRejectionIsRejected() {
    status = 403;
    response = "{\"code\":\"REJECT_CARD_COMPANY\",\"message\":\"결제 승인이 거절되었습니다.\"}";

    assertThatThrownBy(() -> client().confirm("tgen_synthetic", ORDER_ID, 4900, "idem-1"))
        .isInstanceOfSatisfying(
            TossPaymentsException.Rejected.class,
            error -> {
              assertThat(error.code()).isEqualTo("REJECT_CARD_COMPANY");
              assertThat(error.getMessage()).isEqualTo("결제 승인이 거절되었습니다.");
            });
  }

  @Test
  void serverErrorsAlreadyProcessedAndKeyErrorsAreUnknown() {
    for (String[] item :
        new String[][] {
          {"500", "FAILED_INTERNAL_SYSTEM_PROCESSING"},
          {"400", "ALREADY_PROCESSED_PAYMENT"},
          {"409", "IDEMPOTENT_REQUEST_PROCESSING"},
          {"401", "UNAUTHORIZED_KEY"},
          {"400", "INVALID_API_KEY"}
        }) {
      status = Integer.parseInt(item[0]);
      response = "{\"code\":\"" + item[1] + "\",\"message\":\"합성 오류\"}";
      assertThatThrownBy(() -> client().confirm("tgen_synthetic", ORDER_ID, 4900, "idem-1"))
          .isInstanceOf(TossPaymentsException.Unknown.class)
          .extracting(error -> ((TossPaymentsException) error).code())
          .isEqualTo(item[1]);
    }
  }

  @Test
  void lookupFailureIsNeverTreatedAsRejection() {
    status = 404;
    response = "{\"code\":\"NOT_FOUND_PAYMENT\",\"message\":\"존재하지 않는 결제 정보 입니다.\"}";

    assertThatThrownBy(() -> client().lookup("tgen_synthetic"))
        .isInstanceOf(TossPaymentsException.Unknown.class);
  }

  @Test
  void timeoutAndBrokenResponseAreUnknown() {
    response = "not-json";
    assertThatThrownBy(() -> client().confirm("tgen_synthetic", ORDER_ID, 4900, "idem-1"))
        .isInstanceOf(TossPaymentsException.Unknown.class);

    var unreachable =
        new HttpTossPaymentsClient(
            properties(URI.create("http://127.0.0.1:1")), new ObjectMapper());
    assertThatThrownBy(() -> unreachable.confirm("tgen_synthetic", ORDER_ID, 4900, "idem-1"))
        .isInstanceOf(TossPaymentsException.Unknown.class);
  }

  private HttpTossPaymentsClient client() {
    return new HttpTossPaymentsClient(
        properties(URI.create("http://127.0.0.1:" + server.getAddress().getPort())),
        new ObjectMapper());
  }

  private static TossPaymentsProperties properties(URI baseUrl) {
    return new TossPaymentsProperties(
        SECRET,
        "test_gck_synthetic_client",
        baseUrl,
        Duration.ofSeconds(1),
        Duration.ofSeconds(2),
        Duration.ofSeconds(2));
  }
}
