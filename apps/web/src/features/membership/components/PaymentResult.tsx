"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";

import { Container } from "@/components/common/Container";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import {
  MembershipApiError,
  confirmMembershipOrder,
  failMembershipOrder,
  type MembershipOrderConfirmed,
} from "@/features/membership/api";
import { TestPaymentNotice } from "@/features/membership/components/TestPaymentNotice";
import { KST_DATE_TIME, WON } from "@/features/membership/format";

const CARD = "w-full rounded-2xl border border-[#e1e7ed] bg-white px-5 py-8 shadow-sm md:px-8";

/**
 * 같은 결제의 승인 요청은 한 번만 보낸다. 화면이 두 번 그려지거나(개발 모드) 다시 확인을 눌러도 진행 중인 요청을 함께 기다린다.
 * 서버도 같은 주문·paymentKey의 재승인을 기간 연장 없이 처리한다.
 */
const pendingConfirms = new Map<string, Promise<MembershipOrderConfirmed>>();
const recordedFailures = new Set<string>();

function confirmOnce(orderId: string, paymentKey: string, amount: number) {
  const key = `${orderId}:${paymentKey}`;
  let pending = pendingConfirms.get(key);
  if (!pending) {
    pending = confirmMembershipOrder(orderId, paymentKey, amount).finally(() =>
      pendingConfirms.delete(key),
    );
    pendingConfirms.set(key, pending);
  }
  return pending;
}

type SuccessState =
  | { kind: "confirming" }
  | { kind: "done"; result: MembershipOrderConfirmed }
  | { kind: "error"; message: string; retryable: boolean };

/** 결제위젯 성공 주소. 서버가 금액·소유 회원을 대조하고 토스 승인을 마친 뒤에만 완료로 표시한다. */
export function PaymentSuccess() {
  const params = useSearchParams();
  const orderId = params.get("orderId") ?? "";
  const paymentKey = params.get("paymentKey") ?? "";
  const amount = Number(params.get("amount"));
  const valid = Boolean(orderId && paymentKey && Number.isSafeInteger(amount) && amount > 0);
  const [state, setState] = useState<SuccessState>({ kind: "confirming" });

  const confirm = useCallback(() => {
    if (!valid) return;
    confirmOnce(orderId, paymentKey, amount)
      .then((result) => setState({ kind: "done", result }))
      .catch((error: unknown) => {
        const apiError = error instanceof MembershipApiError ? error : null;
        setState({
          kind: "error",
          message: apiError?.message ?? "결제를 확인하지 못했습니다.",
          // 결과 불명(503)·연결 실패는 같은 요청으로 다시 확인한다. 자동으로 다시 결제하지 않는다.
          retryable: !apiError || apiError.status === 0 || apiError.status === 503,
        });
      });
  }, [amount, orderId, paymentKey, valid]);

  useEffect(() => {
    // 성공 주소에 들어오면 바로 승인한다. 토스는 결제 인증 후 10분 안에 승인해야 한다.
    confirm();
  }, [confirm]);

  function retry() {
    setState({ kind: "confirming" });
    confirm();
  }

  if (!valid) {
    return (
      <ResultLayout tone="error" title="결제 정보를 확인할 수 없습니다">
        <p className="text-sm text-[#555]">
          결제 결과 주소가 올바르지 않습니다. 결제 내역을 확인해 주세요.
        </p>
        <ResultActions />
      </ResultLayout>
    );
  }

  if (state.kind === "confirming") {
    return (
      <ResultLayout tone="pending" title="결제를 확인하고 있습니다">
        <p role="status" className="text-sm text-[#555]">
          창을 닫지 말고 잠시 기다려 주세요.
        </p>
      </ResultLayout>
    );
  }

  if (state.kind === "error") {
    return (
      <ResultLayout tone="error" title="결제가 완료되지 않았습니다">
        <p role="alert" className="text-sm text-[#555]">
          {state.message}
        </p>
        {state.retryable && (
          <Button onClick={retry} className="mt-5 h-11 w-full">
            결과 다시 확인
          </Button>
        )}
        <ResultActions />
      </ResultLayout>
    );
  }

  const { order, membership } = state.result;
  return (
    <ResultLayout tone="success" title="PLUS 이용권 결제가 완료되었습니다">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-[#777]">상품</dt>
        <dd className="text-[#222]">{order.orderName}</dd>
        <dt className="text-[#777]">금액</dt>
        <dd className="text-[#222]">{WON.format(order.amount)}원 (테스트 결제)</dd>
        <dt className="text-[#777]">등급</dt>
        <dd className="font-semibold text-primary">{membership.plan}</dd>
        {membership.plusEndsAt && (
          <>
            <dt className="text-[#777]">이용 기간</dt>
            <dd className="text-[#222]">
              {KST_DATE_TIME.format(new Date(membership.plusEndsAt))}까지
            </dd>
          </>
        )}
      </dl>
      <ResultActions />
    </ResultLayout>
  );
}

const FAIL_MESSAGES: Record<string, string> = {
  PAY_PROCESS_CANCELED: "결제를 취소했습니다. 등급은 바뀌지 않았습니다.",
  PAY_PROCESS_ABORTED: "결제가 중단되었습니다. 등급은 바뀌지 않았습니다.",
  REJECT_CARD_COMPANY: "카드사에서 결제를 거절했습니다. 등급은 바뀌지 않았습니다.",
};

/** 결제위젯 실패 주소. 주문을 실패로 기록하고 사유를 안내한다. 등급은 바뀌지 않는다. */
export function PaymentFail() {
  const params = useSearchParams();
  const code = params.get("code") ?? "UNKNOWN";
  const message = params.get("message") ?? "";
  const orderId = params.get("orderId") ?? "";

  useEffect(() => {
    if (!orderId || recordedFailures.has(orderId)) return;
    recordedFailures.add(orderId);
    // 기록에 실패해도 주문은 결제 대기로 남고 등급은 바뀌지 않으므로 화면 안내는 그대로 보여 준다.
    failMembershipOrder(orderId, code, message).catch(() => recordedFailures.delete(orderId));
  }, [code, message, orderId]);

  return (
    <ResultLayout tone="error" title="결제가 완료되지 않았습니다">
      <p role="alert" className="text-sm text-[#555]">
        {FAIL_MESSAGES[code] ?? (message || "결제를 완료하지 못했습니다.")}
      </p>
      {message && FAIL_MESSAGES[code] && <p className="mt-2 text-xs text-[#777]">{message}</p>}
      <p className="mt-2 text-xs text-[#999]">오류 코드: {code}</p>
      <ResultActions retry />
    </ResultLayout>
  );
}

function ResultLayout({
  tone,
  title,
  children,
}: {
  tone: "success" | "error" | "pending";
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 bg-[#fafafa] py-10 md:py-14">
      <Container size="content" className="flex max-w-[560px] flex-col items-center">
        <section aria-labelledby="payment-result-heading" className={CARD}>
          <div className="flex items-center gap-2">
            {tone === "success" && <CircleCheck aria-hidden className="size-6 text-primary" />}
            {tone === "error" && <CircleAlert aria-hidden className="size-6 text-red-500" />}
            <h1 id="payment-result-heading" className="text-xl font-bold text-[#222]">
              {title}
            </h1>
          </div>
          <TestPaymentNotice className="mt-4" />
          <div className="mt-5">{children}</div>
        </section>
      </Container>
    </div>
  );
}

function ResultActions({ retry = false }: { retry?: boolean }) {
  return (
    <div className="mt-6 flex gap-3">
      <Button asChild variant="outline" className="h-11 flex-1">
        <Link href={ROUTES.account}>결제 내역 보기</Link>
      </Button>
      <Button asChild className="h-11 flex-1">
        <Link href={ROUTES.membership}>{retry ? "다시 결제하기" : "멤버십 보기"}</Link>
      </Button>
    </div>
  );
}
