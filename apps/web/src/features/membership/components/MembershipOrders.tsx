"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  MembershipApiError,
  ORDER_STATUS_LABELS,
  REFUND_BLOCK_MESSAGES,
  cancelMembershipOrder,
  fetchMembershipOrders,
  type MembershipOrder,
  type MembershipOrderStatus,
} from "@/features/membership/api";
import { KST_DATE_TIME, WON } from "@/features/membership/format";

const PAGE_SIZE = 5;

const STATUS_STYLES: Record<MembershipOrderStatus, string> = {
  READY: "bg-[#f1f1ee] text-[#5c5e68]",
  PAID: "bg-[#eaf5f1] text-[#1f7a63]",
  FAILED: "bg-[#fbeeea] text-[#b0452f]",
  CANCELED: "bg-[#f6f6f4] text-[#5c5e68]",
};

/**
 * 내 계정의 결제 내역 (WF-MEM-03)과 환불 (WF-MEM-04). 본인 주문만 최신순으로 보여 주며 모든 항목에 테스트 결제를 표시한다. 환불
 * 조건을 만족하는 주문에만 환불 버튼을 두고, 환불하면 등급이 바뀌므로 onChanged로 카드를 다시 불러온다.
 */
export function MembershipOrders({
  memberId,
  onChanged,
}: {
  memberId: number;
  onChanged?: () => void;
}) {
  const [pages, setPages] = useState(1);
  const [result, setResult] = useState<{
    key: string;
    items?: MembershipOrder[];
    hasNext?: boolean;
    error?: string;
  } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const requestKey = `${memberId}:${pages}:${reloadKey}`;

  useEffect(() => {
    const controller = new AbortController();
    // 더 보기는 첫 페이지부터 다시 받아 순서가 섞이지 않게 한다(최대 50건 = 10페이지).
    fetchMembershipOrders(0, Math.min(pages * PAGE_SIZE, 50), controller.signal)
      .then((page) => setResult({ key: requestKey, items: page.items, hasNext: page.hasNext }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setResult({
          key: requestKey,
          error: error instanceof Error ? error.message : "결제 내역을 불러오지 못했습니다.",
        });
      });
    return () => controller.abort();
  }, [pages, requestKey]);

  const current = result?.key === requestKey ? result : null;
  const items = current?.items;

  return (
    <div className="mt-6 border-t border-[#ececea] pt-5">
      <h3 className="text-[13px] font-semibold text-[#5c5e68]">결제 내역</h3>
      <p className="mt-1 text-xs text-[#8a8c95]">
        모든 결제는 테스트 결제이며 실제로 청구되지 않습니다.
      </p>

      {!current && (
        <p role="status" className="mt-4 text-[13px] text-[#8a8c95]">
          결제 내역을 불러오는 중입니다.
        </p>
      )}
      {current?.error && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2">
          <p role="alert" className="text-[13px] text-[#b0452f]">
            {current.error}
          </p>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
            다시 시도
          </Button>
        </div>
      )}
      {items && items.length === 0 && (
        <p className="mt-4 text-[13px] text-[#8a8c95]">결제 내역이 없습니다.</p>
      )}
      {items && items.length > 0 && (
        <ul className="mt-3 divide-y divide-[#f0f0ee] border-t border-[#f0f0ee]">
          {items.map((order) => (
            <li key={order.orderId} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-[#1c1d22]">
                    {order.orderName}
                    {order.testPayment && (
                      <span className="ml-2 rounded bg-[#f6f6f4] px-1.5 py-0.5 text-xs font-medium text-[#5c5e68]">
                        테스트 결제
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-[#8a8c95]">
                    {orderTimeLabel(order)}
                    {order.method ? ` · ${order.method}` : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[13px] font-semibold text-[#1c1d22]">
                    {WON.format(order.amount)}원
                  </p>
                  <span
                    className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[order.status]}`}
                  >
                    {order.refundPending ? "환불 처리 중" : ORDER_STATUS_LABELS[order.status]}
                  </span>
                </div>
              </div>
              {(order.refundable || order.refundPending) && (
                <RefundControl
                  order={order}
                  onDone={() => {
                    setReloadKey((key) => key + 1);
                    onChanged?.();
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {current?.hasNext && pages * PAGE_SIZE < 50 && (
        <Button
          variant="outline"
          size="sm"
          className="mt-2 w-full"
          onClick={() => setPages((count) => count + 1)}
        >
          더 보기
        </Button>
      )}
    </div>
  );
}

function orderTimeLabel(order: MembershipOrder) {
  if (order.status === "CANCELED" && order.canceledAt) {
    return `환불 ${KST_DATE_TIME.format(new Date(order.canceledAt))}`;
  }
  if (order.status === "PAID" && order.approvedAt) {
    return `결제 ${KST_DATE_TIME.format(new Date(order.approvedAt))}`;
  }
  return `주문 ${KST_DATE_TIME.format(new Date(order.createdAt))}`;
}

/** 환불 확인 단계. 사유는 선택이고, 처리 중인 환불은 같은 요청으로 결과를 다시 확인한다. */
function RefundControl({ order, onDone }: { order: MembershipOrder; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const submit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (pending) return;
    setPending(true);
    setMessage(null);
    try {
      await cancelMembershipOrder(order.orderId, reason);
      setOpen(false);
      setMessage({ error: false, text: "환불했어요. 테스트 결제라 실제 청구·환급은 없습니다." });
      onDone();
    } catch (error) {
      const apiError = error instanceof MembershipApiError ? error : null;
      const reasonCode = apiError?.details.reason;
      setMessage({
        error: true,
        text:
          (reasonCode && REFUND_BLOCK_MESSAGES[reasonCode]) ||
          apiError?.message ||
          "환불을 처리하지 못했어요.",
      });
      // 결과 확인이 필요한 상태(503)는 목록을 새로 받아 "환불 처리 중"을 보여 준다. 거절(409)은 사유를 이 자리에 남긴다.
      if (apiError?.status === 503) onDone();
    } finally {
      setPending(false);
    }
  };

  if (order.refundPending) {
    return (
      <div className="mt-2 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3 py-2 text-xs text-[#5c5e68]">
        <p>
          환불 요청을 접수했지만 결제사 결과를 아직 확인하지 못했어요. 그동안 PLUS가 적용되지
          않아요.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2"
          disabled={pending}
          onClick={() => void submit()}
        >
          {pending ? "확인 중..." : "환불 결과 확인"}
        </Button>
        {message && (
          <p role={message.error ? "alert" : "status"} className="mt-1">
            {message.text}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="mt-2">
      {!open ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          환불
        </Button>
      ) : (
        <form onSubmit={submit} className="rounded-md border border-[#ececea] bg-[#f6f6f4] p-3">
          <p className="text-xs leading-5 text-[#5c5e68]">
            결제 후 7일 이내이고 이 이용권으로 AI를 쓰지 않았으면 전액 환불돼요. 환불하면 이
            이용권의 PLUS 기간이 바로 끝나요.
          </p>
          <input
            value={reason}
            maxLength={200}
            placeholder="환불 사유 (선택, 200자 이하)"
            onChange={(event) => setReason(event.target.value)}
            className="mt-2 h-9 w-full rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
          />
          <div className="mt-2 flex gap-2">
            <Button type="submit" size="sm" variant="destructive" disabled={pending}>
              {pending ? "환불 중..." : "전액 환불"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              취소
            </Button>
          </div>
        </form>
      )}
      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={`mt-1 text-xs ${message.error ? "text-[#b0452f]" : "text-[#1f7a63]"}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
