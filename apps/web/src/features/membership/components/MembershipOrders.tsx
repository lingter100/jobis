"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ORDER_STATUS_LABELS,
  fetchMembershipOrders,
  type MembershipOrder,
  type MembershipOrderStatus,
} from "@/features/membership/api";
import { KST_DATE_TIME, WON } from "@/features/membership/format";

const PAGE_SIZE = 5;

const STATUS_STYLES: Record<MembershipOrderStatus, string> = {
  READY: "bg-[#f2f4f7] text-[#555]",
  PAID: "bg-primary/10 text-primary",
  FAILED: "bg-red-50 text-red-700",
  CANCELED: "bg-amber-50 text-amber-800",
};

/** 내 계정의 결제 내역 (WF-MEM-03). 본인 주문만 최신순으로 보여 주며 모든 항목에 테스트 결제를 표시한다. */
export function MembershipOrders({ memberId }: { memberId: number }) {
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
    <div className="mt-6 border-t border-[#eef2f6] pt-5">
      <h3 className="text-base font-bold text-[#222]">결제 내역</h3>
      <p className="mt-1 text-xs text-[#777]">
        모든 결제는 테스트 결제이며 실제로 청구되지 않습니다.
      </p>

      {!current && (
        <p role="status" className="mt-4 text-sm text-[#777]">
          결제 내역을 불러오는 중입니다.
        </p>
      )}
      {current?.error && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-red-50 px-4 py-3">
          <p role="alert" className="text-sm text-red-700">
            {current.error}
          </p>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
            다시 시도
          </Button>
        </div>
      )}
      {items && items.length === 0 && (
        <p className="mt-4 text-sm text-[#777]">결제 내역이 없습니다.</p>
      )}
      {items && items.length > 0 && (
        <ul className="mt-4 divide-y divide-[#eef2f6]">
          {items.map((order) => (
            <li key={order.orderId} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#222]">
                  {order.orderName}
                  {order.testPayment && (
                    <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                      테스트 결제
                    </span>
                  )}
                </p>
                <p className="mt-1 text-xs text-[#777]">
                  {orderTimeLabel(order)}
                  {order.method ? ` · ${order.method}` : ""}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold text-[#222]">{WON.format(order.amount)}원</p>
                <span
                  className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[order.status]}`}
                >
                  {ORDER_STATUS_LABELS[order.status]}
                </span>
              </div>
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
