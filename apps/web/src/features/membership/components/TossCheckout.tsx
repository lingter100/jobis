"use client";

import { useEffect, useRef, useState } from "react";
import { loadTossPayments, type TossPaymentsWidgets } from "@tosspayments/tosspayments-sdk";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import type { MembershipOrderCreated } from "@/features/membership/api";
import { TestPaymentNotice } from "@/features/membership/components/TestPaymentNotice";
import { WON } from "@/features/membership/format";

const METHODS_ID = "membership-payment-methods";
const AGREEMENT_ID = "membership-payment-agreement";

/** 결제 결과를 돌려받을 주소. 정적 export가 trailingSlash를 쓰므로 끝에 /를 붙인다. */
function resultUrl(kind: "success" | "fail") {
  return `${window.location.origin}${ROUTES.membership}/${kind}/`;
}

/**
 * 토스페이먼츠 결제위젯(주문서형)으로 서버가 만든 주문을 결제한다. 금액·주문 ID는 서버 응답 그대로 쓰며, 결제가 끝나면 토스가
 * 성공·실패 주소로 이동시킨다. 최종 승인은 성공 화면에서 서버가 금액을 대조한 뒤에 한다.
 */
export function TossCheckout({ order }: { order: MembershipOrderCreated }) {
  const widgets = useRef<TossPaymentsWidgets | null>(null);
  const [ready, setReady] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const destroyers: (() => Promise<void>)[] = [];
    (async () => {
      try {
        const tossPayments = await loadTossPayments(order.clientKey);
        if (cancelled) return;
        const instance = tossPayments.widgets({ customerKey: order.customerKey });
        await instance.setAmount({ currency: "KRW", value: order.amount });
        const [methods, agreement] = await Promise.all([
          instance.renderPaymentMethods({ selector: `#${METHODS_ID}` }),
          instance.renderAgreement({ selector: `#${AGREEMENT_ID}` }),
        ]);
        destroyers.push(methods.destroy, agreement.destroy);
        if (cancelled) {
          await Promise.all(destroyers.map((destroy) => destroy().catch(() => undefined)));
          return;
        }
        widgets.current = instance;
        setReady(true);
      } catch {
        if (!cancelled) {
          setError("결제 화면을 불러오지 못했습니다. 새로고침한 뒤 다시 시도해 주세요.");
        }
      }
    })();
    return () => {
      cancelled = true;
      widgets.current = null;
      destroyers.forEach((destroy) => void destroy().catch(() => undefined));
    };
  }, [order.amount, order.clientKey, order.customerKey]);

  async function pay() {
    if (!widgets.current || requesting) return;
    setRequesting(true);
    setError("");
    try {
      await widgets.current.requestPayment({
        orderId: order.orderId,
        orderName: order.orderName,
        successUrl: resultUrl("success"),
        failUrl: resultUrl("fail"),
      });
    } catch (cause) {
      // 결제창을 닫는 등 이동 전에 끝난 요청. 주문은 결제 대기로 남고 같은 화면에서 다시 결제할 수 있다.
      const message =
        cause &&
        typeof cause === "object" &&
        "message" in cause &&
        typeof cause.message === "string"
          ? cause.message
          : "결제를 요청하지 못했습니다.";
      setError(message);
    } finally {
      setRequesting(false);
    }
  }

  return (
    <section
      aria-labelledby="membership-checkout-heading"
      className="mt-6 border-t border-[#ececea] pt-5"
    >
      <h2 id="membership-checkout-heading" className="text-[15px] font-semibold text-[#1c1d22]">
        {order.orderName} · {WON.format(order.amount)}원
      </h2>
      <TestPaymentNotice className="mt-3" />
      <div id={METHODS_ID} className="mt-4" />
      <div id={AGREEMENT_ID} />
      {!ready && !error && (
        <p role="status" className="mt-4 text-[13px] text-[#8a8c95]">
          결제 화면을 불러오는 중입니다.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
        >
          {error}
        </p>
      )}
      <Button
        type="button"
        onClick={pay}
        disabled={!ready || requesting}
        className="mt-4 h-9 w-full"
      >
        {requesting ? "결제창을 여는 중..." : `${WON.format(order.amount)}원 테스트 결제하기`}
      </Button>
    </section>
  );
}
