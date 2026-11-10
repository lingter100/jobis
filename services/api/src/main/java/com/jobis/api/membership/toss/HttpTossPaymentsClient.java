package com.jobis.api.membership.toss;

import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 토스페이먼츠 코어 API를 {@code java.net.http}로 호출한다. 인증은 {@code Basic base64("<시크릿 키>:")}이다.
 *
 * <p>응답을 받지 못했거나(시간 초과·연결 실패), 5xx, 이미 처리됨, 멱등 요청 처리 중, 키 오류는 결과를 알 수 없는 것으로
 * 분류한다. 그 밖의 4xx는 토스가 승인을 거절한 것으로 본다.
 */
@Component
public class HttpTossPaymentsClient implements TossPaymentsClient {
  private static final int MAX_RESPONSE_BYTES = 64_000;

  /** 4xx지만 결제 결과를 단정할 수 없어 조회로 확인해야 하는 코드. */
  private static final Set<String> UNKNOWN_CODES =
      Set.of(
          "ALREADY_PROCESSED_PAYMENT",
          "ALREADY_CANCELED_PAYMENT",
          "FORBIDDEN_CONSECUTIVE_REQUEST",
          "IDEMPOTENT_REQUEST_PROCESSING",
          "INVALID_API_KEY",
          "UNAUTHORIZED_KEY",
          "INVALID_AUTHORIZE_AUTH",
          "TOO_MANY_REQUESTS");

  private final TossPaymentsProperties properties;
  private final ObjectMapper mapper;
  private final HttpClient client;

  public HttpTossPaymentsClient(TossPaymentsProperties properties, ObjectMapper mapper) {
    this.properties = properties;
    this.mapper = mapper;
    this.client =
        HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(properties.connectTimeout())
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
  }

  @Override
  public TossPayment confirm(String paymentKey, String orderId, long amount, String idempotencyKey) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("paymentKey", paymentKey);
    body.put("orderId", orderId);
    body.put("amount", amount);
    HttpRequest request =
        authorized(uri("/v1/payments/confirm"), properties.confirmTimeout())
            .header("Content-Type", "application/json")
            .header("Idempotency-Key", idempotencyKey)
            .POST(
                HttpRequest.BodyPublishers.ofString(
                    mapper.writeValueAsString(body), StandardCharsets.UTF_8))
            .build();
    return send(request);
  }

  @Override
  public TossPayment cancel(
      String paymentKey, String cancelReason, long refundableAmount, String idempotencyKey) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("cancelReason", cancelReason);
    body.put("refundableAmount", refundableAmount);
    HttpRequest request =
        authorized(
                uri("/v1/payments/" + URLEncoder.encode(paymentKey, StandardCharsets.UTF_8) + "/cancel"),
                properties.confirmTimeout())
            .header("Content-Type", "application/json")
            .header("Idempotency-Key", idempotencyKey)
            .POST(
                HttpRequest.BodyPublishers.ofString(
                    mapper.writeValueAsString(body), StandardCharsets.UTF_8))
            .build();
    return send(request);
  }

  @Override
  public TossPayment lookup(String paymentKey) {
    HttpRequest request =
        authorized(
                uri("/v1/payments/" + URLEncoder.encode(paymentKey, StandardCharsets.UTF_8)),
                properties.lookupTimeout())
            .GET()
            .build();
    try {
      return send(request);
    } catch (TossPaymentsException.Rejected rejected) {
      // 조회 실패는 결제 결과를 뜻하지 않는다.
      throw new TossPaymentsException.Unknown(rejected.code(), rejected.getMessage());
    }
  }

  private HttpRequest.Builder authorized(URI uri, Duration timeout) {
    if (!properties.configured()) {
      throw new TossPaymentsException.Unknown("PAYMENT_NOT_CONFIGURED", "토스페이먼츠 키가 없습니다.");
    }
    String credential =
        Base64.getEncoder()
            .encodeToString((properties.secretKey() + ":").getBytes(StandardCharsets.UTF_8));
    return HttpRequest.newBuilder(uri)
        .timeout(timeout)
        .header("Authorization", "Basic " + credential)
        .header("Accept", "application/json");
  }

  private URI uri(String path) {
    return URI.create(properties.baseUrl().toString().replaceAll("/+$", "") + path);
  }

  private TossPayment send(HttpRequest request) {
    HttpResponse<InputStream> response;
    byte[] bytes;
    try {
      response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream input = response.body()) {
        bytes = input.readNBytes(MAX_RESPONSE_BYTES + 1);
      }
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      throw new TossPaymentsException.Unknown("NETWORK_ERROR", "토스페이먼츠 응답을 받지 못했습니다.");
    } catch (Exception error) {
      throw new TossPaymentsException.Unknown("NETWORK_ERROR", "토스페이먼츠 응답을 받지 못했습니다.");
    }
    if (bytes.length > MAX_RESPONSE_BYTES) {
      throw new TossPaymentsException.Unknown("INVALID_RESPONSE", "토스페이먼츠 응답이 너무 깁니다.");
    }
    JsonNode node;
    try {
      node = mapper.readTree(bytes);
    } catch (Exception error) {
      throw new TossPaymentsException.Unknown("INVALID_RESPONSE", "토스페이먼츠 응답을 해석하지 못했습니다.");
    }
    int status = response.statusCode();
    if (status == 200) return payment(node);
    String code = text(node, "code");
    String message = text(node, "message");
    code = code == null ? "HTTP_" + status : code;
    message = message == null ? "토스페이먼츠 요청이 실패했습니다." : message;
    if (status >= 500 || status == 401 || status == 429 || UNKNOWN_CODES.contains(code)) {
      throw new TossPaymentsException.Unknown(code, message);
    }
    if (status >= 400) throw new TossPaymentsException.Rejected(code, message);
    throw new TossPaymentsException.Unknown(code, message);
  }

  private TossPayment payment(JsonNode node) {
    String paymentKey = text(node, "paymentKey");
    String orderId = text(node, "orderId");
    String status = text(node, "status");
    JsonNode total = node.get("totalAmount");
    if (paymentKey == null || orderId == null || status == null || total == null || !total.isNumber()) {
      throw new TossPaymentsException.Unknown("INVALID_RESPONSE", "토스페이먼츠 응답에 결제 정보가 없습니다.");
    }
    Instant approvedAt = null;
    String approved = text(node, "approvedAt");
    if (approved != null) {
      try {
        approvedAt = OffsetDateTime.parse(approved).toInstant();
      } catch (Exception error) {
        throw new TossPaymentsException.Unknown("INVALID_RESPONSE", "토스페이먼츠 승인 시각을 해석하지 못했습니다.");
      }
    }
    JsonNode failure = node.get("failure");
    Instant canceledAt = null;
    JsonNode cancels = node.get("cancels");
    if (cancels != null && cancels.isArray()) {
      for (JsonNode cancel : cancels) {
        String value = text(cancel, "canceledAt");
        if (value == null) continue;
        try {
          Instant at = OffsetDateTime.parse(value).toInstant();
          if (canceledAt == null || at.isAfter(canceledAt)) canceledAt = at;
        } catch (Exception error) {
          throw new TossPaymentsException.Unknown("INVALID_RESPONSE", "토스페이먼츠 취소 시각을 해석하지 못했습니다.");
        }
      }
    }
    return new TossPayment(
        paymentKey,
        orderId,
        status,
        total.asLong(),
        text(node, "method"),
        approvedAt,
        failure == null ? null : text(failure, "code"),
        failure == null ? null : text(failure, "message"),
        canceledAt);
  }

  private static String text(JsonNode node, String field) {
    JsonNode value = node == null ? null : node.get(field);
    return value == null || value.isNull() || !value.isValueNode() ? null : value.asString();
  }
}
