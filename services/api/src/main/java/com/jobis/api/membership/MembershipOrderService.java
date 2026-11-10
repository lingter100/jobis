package com.jobis.api.membership;

import com.jobis.api.membership.toss.TossPayment;
import com.jobis.api.membership.toss.TossPaymentsClient;
import com.jobis.api.membership.toss.TossPaymentsException;
import com.jobis.api.membership.toss.TossPaymentsProperties;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * PLUS 이용권 주문과 토스페이먼츠 테스트 결제 승인 (WF-MEM-02·03, ADR-0149, docs/contracts/membership.md).
 *
 * <p>금액은 주문 생성 때 서버 설정으로 정하고, 승인 요청의 금액·소유 회원을 저장한 주문과 대조한 뒤에만 토스 승인 API를 부른다.
 * 토스 호출은 DB 트랜잭션 밖에서 하고, 승인되면 한 트랜잭션에서 READY 주문만 PAID로 바꾸며 PLUS 기간을 만든다. 결과를 알 수
 * 없으면 토스 조회로 확인하고, 자동으로 다시 결제하지 않는다.
 */
@Service
public class MembershipOrderService {
  private static final Logger log = LoggerFactory.getLogger(MembershipOrderService.class);
  private static final Pattern ORDER_ID =
      Pattern.compile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");
  static final Duration REFUND_WINDOW = Duration.ofDays(7);
  /** 결제위젯 customerKey. 회원을 알아볼 수 있는 값을 토스에 보내지 않는다(비회원 결제). */
  static final String CUSTOMER_KEY = "ANONYMOUS";
  /** 환불 사유를 비워 두면 토스 필수 값 cancelReason에 쓰는 문구. */
  static final String DEFAULT_CANCEL_REASON = "회원 요청 환불";

  private static final String SELECT_ORDER =
      """
      SELECT o.id, o.member_id, o.order_name, o.amount, o.period_days, o.test_payment, o.status,
             o.payment_key, o.method, o.approved_at, o.canceled_at, o.created_at,
             p.id AS period_id, p.ai_request_count, p.revoked_at AS period_revoked_at,
             p.revoke_reason AS period_revoke_reason,
             EXISTS (
               SELECT 1 FROM member_membership l
               WHERE p.id IS NOT NULL AND l.member_id=o.member_id AND l.revoked_at IS NULL
                 AND l.starts_at>p.starts_at
             ) AS later_period
      FROM membership_order o
      LEFT JOIN member_membership p ON p.order_id=o.id
      """;

  private final JdbcTemplate jdbc;
  private final Clock clock;
  private final MembershipProperties properties;
  private final TossPaymentsProperties toss;
  private final TossPaymentsClient tossClient;
  private final MembershipService memberships;
  private final TransactionTemplate transaction;

  public MembershipOrderService(
      JdbcTemplate jdbc,
      Clock clock,
      MembershipProperties properties,
      TossPaymentsProperties toss,
      TossPaymentsClient tossClient,
      MembershipService memberships,
      PlatformTransactionManager transactionManager) {
    this.jdbc = jdbc;
    this.clock = clock;
    this.properties = properties;
    this.toss = toss;
    this.tossClient = tossClient;
    this.memberships = memberships;
    this.transaction = new TransactionTemplate(transactionManager);
  }

  /** 서버 설정의 가격·기간으로 READY 주문을 만든다. 웹은 응답 값으로 결제위젯을 띄우며 금액을 바꿀 수 없다. */
  public Created create(long memberId, String plan) {
    if (!MembershipPlan.PLUS.name().equals(plan)) throw MembershipOrderException.planInvalid();
    if (!toss.configured()) throw MembershipOrderException.notConfigured();
    String orderId = UUID.randomUUID().toString();
    int days = properties.plusPeriodDays();
    int amount = properties.plusPrice();
    String orderName = "Jobis PLUS " + days + "일 이용권";
    Timestamp now = Timestamp.from(clock.instant());
    jdbc.update(
        """
        INSERT INTO membership_order
        (id, member_id, plan, period_days, order_name, amount, test_payment, status, created_at, updated_at)
        VALUES (?, ?, 'PLUS', ?, ?, ?, TRUE, 'READY', ?, ?)
        """,
        orderId,
        memberId,
        days,
        orderName,
        amount,
        now,
        now);
    return new Created(orderId, orderName, amount, true, CUSTOMER_KEY, toss.clientKey());
  }

  /** 결제위젯 성공 주소가 받은 값으로 승인한다. 처리 순서는 계약 문서의 1~6번을 따른다. */
  public Confirmed confirm(long memberId, String orderId, String paymentKey, long amount) {
    // 1. 세션 회원의 주문이 아니면 없는 주문과 같이 404
    OrderRow order = find(memberId, orderId);
    // 2. 저장 금액과 다르면 토스를 부르지 않는다
    if (order.amount() != amount) throw MembershipOrderException.amountMismatch();
    // 3. 같은 paymentKey로 이미 승인된 주문은 기간을 늘리지 않고 기존 결과
    if ("PAID".equals(order.status())) {
      if (paymentKey.equals(order.paymentKey())) return confirmed(memberId, order);
      throw MembershipOrderException.notReady();
    }
    if (!"READY".equals(order.status())) throw MembershipOrderException.notReady();
    if (!toss.configured()) throw MembershipOrderException.notConfigured();

    // 4~6. 토스 승인. 같은 주문·paymentKey는 같은 멱등 키로 보내 중복 승인을 막는다
    TossPayment payment;
    try {
      payment = tossClient.confirm(paymentKey, orderId, amount, idempotencyKey(orderId, paymentKey));
    } catch (TossPaymentsException.Rejected rejected) {
      log.info("멤버십 결제 승인 거절 orderId={} code={}", orderId, rejected.code());
      markFailed(memberId, orderId, rejected.code(), rejected.getMessage());
      throw MembershipOrderException.rejected(rejected.code(), rejected.getMessage());
    } catch (TossPaymentsException.Unknown unknown) {
      log.warn("멤버십 결제 승인 결과 불명, 조회로 확인 orderId={} code={}", orderId, unknown.code());
      payment = lookup(orderId, paymentKey);
    }
    return settle(memberId, order, paymentKey, payment);
  }

  /** 결제위젯 실패 주소에서 부른다. READY 주문만 FAILED로 바꾸고, 이미 끝난 주문은 그대로 돌려준다. 등급은 바뀌지 않는다. */
  public MembershipOrderView fail(long memberId, String orderId, String code, String message) {
    find(memberId, orderId);
    markFailed(
        memberId,
        orderId,
        code == null || code.isBlank() ? "UNKNOWN" : code,
        message == null ? "" : message);
    return view(find(memberId, orderId), clock.instant());
  }

  /** 본인 주문만 최신순. */
  public OrderPage list(long memberId, int page, int size) {
    if (page < 0 || page > 10_000 || size < 1 || size > 50) throw MembershipOrderException.invalidPage();
    List<OrderRow> rows =
        jdbc.query(
            SELECT_ORDER + " WHERE o.member_id=? ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?",
            MembershipOrderService::row,
            memberId,
            size + 1,
            page * size);
    Instant now = clock.instant();
    boolean hasNext = rows.size() > size;
    List<MembershipOrderView> items =
        rows.stream().limit(size).map(row -> view(row, now)).toList();
    return new OrderPage(items, page, size, hasNext);
  }

  /**
   * 회원 직접 전액 환불 (WF-MEM-04, ADR-0149 결정 7, S15P31B103-344). 조건: 결제 완료, 승인 후 7일 이내, 그 이용 기간의 AI
   * 요청 0회, 그 뒤에 이어진 기간 없음.
   *
   * <p>회원 행·주문 행·기간 행을 잠근 트랜잭션에서 조건을 확인하고 기간을 REFUND로 먼저 회수한다. 토스 응답을 기다리는 동안 AI를
   * 쓰지 못하게 하려는 것이며, 토스 호출 중에는 DB 잠금을 쥐지 않는다. 토스가 취소하면 주문을 CANCELED로 바꾸고, 거절하면 회수를
   * 되돌린다. 결과를 알 수 없으면 조회로 확인하고, 그래도 모르면 "환불 처리 중"(주문 PAID + 기간 REFUND 회수)으로 두고 503을
   * 준다. 같은 요청을 다시 보내면 조건 검사 없이 같은 멱등 키로 결과를 다시 확인한다.
   */
  public Confirmed cancel(long memberId, String orderId, String reason) {
    OrderRow order = find(memberId, orderId);
    if ("CANCELED".equals(order.status())) return confirmed(memberId, order);
    String cancelReason =
        reason == null || reason.isBlank() ? DEFAULT_CANCEL_REASON : truncate(reason.strip(), 200);
    if (!toss.configured()) throw MembershipOrderException.notConfigured();

    RefundAttempt attempt = transaction.execute(status -> beginRefund(memberId, orderId));
    if (attempt == null) return confirmed(memberId, find(memberId, orderId));
    String key = cancelIdempotencyKey(orderId, attempt.revokedAt());

    TossPayment payment;
    try {
      payment = tossClient.cancel(attempt.paymentKey(), cancelReason, attempt.amount(), key);
    } catch (TossPaymentsException.Rejected rejected) {
      log.info("멤버십 환불 거절 orderId={} code={}", orderId, rejected.code());
      restoreRefundedPeriod(memberId, attempt);
      throw MembershipOrderException.refundNotAllowed(
          "PAYMENT_NOT_CANCELABLE", rejected.code(), rejected.getMessage());
    } catch (TossPaymentsException.Unknown unknown) {
      log.warn("멤버십 환불 결과 불명, 조회로 확인 orderId={} code={}", orderId, unknown.code());
      payment = lookup(orderId, attempt.paymentKey());
    }

    if (!orderId.equals(payment.orderId()) || !attempt.paymentKey().equals(payment.paymentKey())) {
      log.error("멤버십 환불 결제 정보가 주문과 다름 orderId={}", orderId);
      throw MembershipOrderException.unavailable();
    }
    if (payment.canceled()) return finishRefund(memberId, orderId, cancelReason, payment);
    if (payment.done()) {
      // 취소되지 않은 것이 확인됐다. 회수를 되돌리고 다시 시도하게 한다.
      log.warn("멤버십 환불이 적용되지 않음 orderId={}", orderId);
      restoreRefundedPeriod(memberId, attempt);
      throw MembershipOrderException.unavailable();
    }
    log.error("멤버십 환불 중 예상하지 못한 결제 상태 orderId={} status={}", orderId, payment.status());
    throw MembershipOrderException.unavailable();
  }

  /**
   * 잠근 상태에서 환불 조건을 확인하고 기간을 먼저 회수한다. 이미 환불 처리 중이면 그 시도를 이어서 쓴다. 이미 취소됐으면 null.
   */
  private RefundAttempt beginRefund(long memberId, String orderId) {
    memberships.lockMember(memberId);
    jdbc.query(
        "SELECT id FROM membership_order WHERE id=? AND member_id=? FOR UPDATE",
        rs -> null,
        orderId,
        memberId);
    List<PeriodLock> periods =
        jdbc.query(
            """
            SELECT id, revoked_at, revoke_reason FROM member_membership
            WHERE order_id=? AND member_id=? FOR UPDATE
            """,
            (rs, row) -> {
              Timestamp revoked = rs.getTimestamp("revoked_at");
              return new PeriodLock(
                  rs.getLong("id"),
                  revoked == null ? null : revoked.toInstant(),
                  rs.getString("revoke_reason"));
            },
            orderId,
            memberId);
    // 잠근 뒤에 읽어 진행 중인 AI 요청 수와 이어진 기간을 최신 값으로 본다.
    OrderRow order = find(memberId, orderId);
    if ("CANCELED".equals(order.status())) return null;
    if (refundPending(order) && periods.size() == 1) {
      return new RefundAttempt(
          periods.getFirst().id(), periods.getFirst().revokedAt(), order.paymentKey(), order.amount());
    }
    // DB(DATETIME(6))에 저장되는 정밀도로 맞춰 되돌릴 때 같은 시각으로 찾는다.
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    String blocked = refundBlockReason(order, now);
    if (blocked != null) throw MembershipOrderException.refundNotAllowed(blocked, null, null);
    long periodId = order.periodId();
    jdbc.update(
        """
        UPDATE member_membership SET revoked_at=?, revoke_reason='REFUND'
        WHERE id=? AND member_id=? AND revoked_at IS NULL
        """,
        Timestamp.from(now),
        periodId,
        memberId);
    return new RefundAttempt(periodId, now, order.paymentKey(), order.amount());
  }

  private Confirmed finishRefund(
      long memberId, String orderId, String cancelReason, TossPayment payment) {
    Instant canceledAt = payment.canceledAt() == null ? clock.instant() : payment.canceledAt();
    jdbc.update(
        """
        UPDATE membership_order
        SET status='CANCELED', canceled_at=?, cancel_reason=?, updated_at=?
        WHERE id=? AND member_id=? AND status='PAID'
        """,
        Timestamp.from(canceledAt),
        cancelReason,
        Timestamp.from(clock.instant()),
        orderId,
        memberId);
    log.info("멤버십 환불 완료 orderId={}", orderId);
    return confirmed(memberId, find(memberId, orderId));
  }

  /** 토스가 취소하지 않았으면 이번 시도로 회수한 기간을 되돌린다. */
  private void restoreRefundedPeriod(long memberId, RefundAttempt attempt) {
    jdbc.update(
        """
        UPDATE member_membership SET revoked_at=NULL, revoke_reason=NULL
        WHERE id=? AND member_id=? AND revoke_reason='REFUND' AND revoked_at=?
        """,
        attempt.periodId(),
        memberId,
        Timestamp.from(attempt.revokedAt()));
  }

  /**
   * 환불 시도마다(기간을 회수한 시각마다) 다른 멱등 키를 쓴다. 같은 시도를 다시 확인할 때는 같은 키라 중복 취소되지 않고, 거절·미적용으로
   * 되돌린 뒤 새로 시도하면 새 키라 토스가 이전 오류 응답을 재사용하지 않는다.
   */
  static String cancelIdempotencyKey(String orderId, Instant revokedAt) {
    return UUID.nameUUIDFromBytes(
            ("membership-cancel:" + orderId + ":" + revokedAt.toEpochMilli())
                .getBytes(StandardCharsets.UTF_8))
        .toString();
  }

  private record RefundAttempt(long periodId, Instant revokedAt, String paymentKey, int amount) {}

  private record PeriodLock(long id, Instant revokedAt, String revokeReason) {}

  private Confirmed settle(long memberId, OrderRow order, String paymentKey, TossPayment payment) {
    String orderId = order.id();
    if (!orderId.equals(payment.orderId())
        || !paymentKey.equals(payment.paymentKey())
        || payment.totalAmount() != order.amount()) {
      // 다른 주문의 결제이거나 금액이 다르면 승인으로 반영하지 않고 운영 확인 대상으로 남긴다.
      log.error("멤버십 결제 정보가 주문과 다름 orderId={} status={}", orderId, payment.status());
      throw MembershipOrderException.unavailable();
    }
    if (payment.done()) return approve(memberId, order, paymentKey, payment);
    if (payment.ended()) {
      String code = payment.failureCode() == null ? "PAYMENT_" + payment.status() : payment.failureCode();
      String message =
          payment.failureMessage() == null ? "결제가 완료되지 않았습니다." : payment.failureMessage();
      markFailed(memberId, orderId, code, message);
      throw MembershipOrderException.rejected(code, message);
    }
    log.warn("멤버십 결제가 아직 승인되지 않음 orderId={} status={}", orderId, payment.status());
    throw MembershipOrderException.unavailable();
  }

  private Confirmed approve(long memberId, OrderRow order, String paymentKey, TossPayment payment) {
    Instant now = clock.instant();
    Instant approvedAt = payment.approvedAt() == null ? now : payment.approvedAt();
    Boolean granted =
        transaction.execute(
            status -> {
              // 토스가 승인한 결제는 잃지 않도록, 확인 도중 실패 주소가 먼저 FAILED로 바꾼 주문도 PAID로 고친다.
              int updated =
                  jdbc.update(
                      """
                      UPDATE membership_order
                      SET status='PAID', payment_key=?, method=?, approved_at=?,
                          failure_code=NULL, failure_message=NULL, updated_at=?
                      WHERE id=? AND member_id=? AND status IN ('READY', 'FAILED')
                      """,
                      paymentKey,
                      truncate(payment.method(), 30),
                      Timestamp.from(approvedAt),
                      Timestamp.from(now),
                      order.id(),
                      memberId);
              if (updated == 0) return false;
              memberships.grantPlus(memberId, "PAYMENT", order.id(), order.periodDays(), now);
              return true;
            });
    OrderRow current = find(memberId, order.id());
    if (!Boolean.TRUE.equals(granted)
        && !("PAID".equals(current.status()) && paymentKey.equals(current.paymentKey()))) {
      log.error("멤버십 결제 승인 반영 실패 orderId={} status={}", order.id(), current.status());
      throw MembershipOrderException.notReady();
    }
    if (Boolean.TRUE.equals(granted)) log.info("멤버십 결제 승인 orderId={}", order.id());
    return confirmed(memberId, current);
  }

  private TossPayment lookup(String orderId, String paymentKey) {
    try {
      return tossClient.lookup(paymentKey);
    } catch (TossPaymentsException error) {
      log.warn("멤버십 결제 조회 실패 orderId={} code={}", orderId, error.code());
      throw MembershipOrderException.unavailable();
    }
  }

  private void markFailed(long memberId, String orderId, String code, String message) {
    jdbc.update(
        """
        UPDATE membership_order
        SET status='FAILED', failure_code=?, failure_message=?, updated_at=?
        WHERE id=? AND member_id=? AND status='READY'
        """,
        truncate(code, 100),
        truncate(message, 500),
        Timestamp.from(clock.instant()),
        orderId,
        memberId);
  }

  private OrderRow find(long memberId, String orderId) {
    if (orderId == null || !ORDER_ID.matcher(orderId).matches()) {
      throw MembershipOrderException.notFound();
    }
    List<OrderRow> rows =
        jdbc.query(
            SELECT_ORDER + " WHERE o.id=? AND o.member_id=?",
            MembershipOrderService::row,
            orderId,
            memberId);
    if (rows.isEmpty()) throw MembershipOrderException.notFound();
    return rows.getFirst();
  }

  private Confirmed confirmed(long memberId, OrderRow order) {
    MembershipService.Status status = memberships.status(memberId);
    return new Confirmed(
        view(order, clock.instant()), new Confirmed.Membership(status.plan(), status.plusEndsAt()));
  }

  private static MembershipOrderView view(OrderRow row, Instant now) {
    return new MembershipOrderView(
        row.id(),
        row.orderName(),
        row.amount(),
        row.status(),
        row.testPayment(),
        row.method(),
        row.createdAt(),
        row.approvedAt(),
        row.canceledAt(),
        refundBlockReason(row, now) == null,
        refundPending(row));
  }

  /**
   * 환불 조건(ADR-0149 7번)을 만족하지 않는 이유. 만족하면 null. 환불 요청 API는 S15P31B103-344에서 같은 판단을 쓴다.
   *
   * @return NOT_PAID, WINDOW_EXPIRED, AI_USED, LATER_PERIOD_EXISTS 중 하나 또는 null
   */
  static String refundBlockReason(OrderRow row, Instant now) {
    if (!"PAID".equals(row.status()) || row.approvedAt() == null || row.periodId() == null) {
      return "NOT_PAID";
    }
    if (row.periodRevoked()) return "NOT_PAID";
    if (!now.isBefore(row.approvedAt().plus(REFUND_WINDOW))) return "WINDOW_EXPIRED";
    if (row.aiRequestCount() > 0) return "AI_USED";
    if (row.laterPeriod()) return "LATER_PERIOD_EXISTS";
    return null;
  }

  /** 환불을 요청해 기간을 회수했지만 주문은 아직 결제 완료인 상태(토스 취소 결과 확인 전). */
  static boolean refundPending(OrderRow row) {
    return "PAID".equals(row.status()) && row.periodRevoked() && "REFUND".equals(row.periodRevokeReason());
  }

  /** 같은 주문·paymentKey의 승인 요청은 같은 멱등 키를 쓴다(UUID 형식, 300자 이하). */
  static String idempotencyKey(String orderId, String paymentKey) {
    return UUID.nameUUIDFromBytes(
            ("membership-confirm:" + orderId + ":" + paymentKey).getBytes(StandardCharsets.UTF_8))
        .toString();
  }

  private static String truncate(String value, int max) {
    if (value == null) return null;
    return value.length() <= max ? value : value.substring(0, max);
  }

  private static OrderRow row(ResultSet rs, int rowNum) throws SQLException {
    long periodId = rs.getLong("period_id");
    Long period = rs.wasNull() ? null : periodId;
    return new OrderRow(
        rs.getString("id"),
        rs.getString("order_name"),
        rs.getInt("amount"),
        rs.getInt("period_days"),
        rs.getBoolean("test_payment"),
        rs.getString("status"),
        rs.getString("payment_key"),
        rs.getString("method"),
        instant(rs, "approved_at"),
        instant(rs, "canceled_at"),
        instant(rs, "created_at"),
        period,
        rs.getInt("ai_request_count"),
        rs.getTimestamp("period_revoked_at") != null,
        rs.getBoolean("later_period"),
        rs.getString("period_revoke_reason"));
  }

  private static Instant instant(ResultSet rs, String column) throws SQLException {
    Timestamp value = rs.getTimestamp(column);
    return value == null ? null : value.toInstant();
  }

  record OrderRow(
      String id,
      String orderName,
      int amount,
      int periodDays,
      boolean testPayment,
      String status,
      String paymentKey,
      String method,
      Instant approvedAt,
      Instant canceledAt,
      Instant createdAt,
      Long periodId,
      int aiRequestCount,
      boolean periodRevoked,
      boolean laterPeriod,
      String periodRevokeReason) {}

  /** POST /membership/orders 응답. clientKey는 결제위젯 테스트 클라이언트 키(공개 값)다. */
  public record Created(
      String orderId,
      String orderName,
      int amount,
      boolean testPayment,
      String customerKey,
      String clientKey) {}

  /** POST /membership/orders/{orderId}/confirm 응답. */
  public record Confirmed(MembershipOrderView order, Membership membership) {
    public record Membership(MembershipPlan plan, Instant plusEndsAt) {}
  }

  /** GET /membership/orders 응답. */
  public record OrderPage(List<MembershipOrderView> items, int page, int size, boolean hasNext) {}
}
