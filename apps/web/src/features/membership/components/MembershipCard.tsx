"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Crown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { fetchMembership, type AiTaskType, type Membership } from "@/features/membership/api";
import { MembershipOrders } from "@/features/membership/components/MembershipOrders";

const CARD = "w-full max-w-[640px] border-b border-[#ececea] px-5 py-6";

const TASK_LABELS: Record<AiTaskType, string> = {
  DRAFT: "AI 초안",
  REVISION: "AI 첨삭",
};

const DATE_TIME = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * 내 계정의 멤버십: 등급·PLUS 만료·오늘 AI 사용량(WF-MEM-01)과 PLUS 이용권 구매·결제 내역(WF-MEM-02·03, ADR-0149).
 */
export function MembershipCard({ memberId }: { memberId: number }) {
  const [result, setResult] = useState<{
    memberId: number;
    membership?: Membership;
    error?: string;
  } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchMembership(controller.signal)
      .then((membership) => setResult({ memberId, membership }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setResult({
          memberId,
          error: error instanceof Error ? error.message : "멤버십 정보를 불러오지 못했습니다.",
        });
      });
    return () => controller.abort();
  }, [memberId, reloadKey]);

  // 다른 계정으로 바뀌면 이전 계정의 응답을 보여 주지 않는다.
  const current = result?.memberId === memberId ? result : null;
  const membership = current?.membership;

  return (
    <section aria-labelledby="account-membership-heading" className={CARD}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="account-membership-heading" className="text-[15px] font-semibold text-[#1c1d22]">
          멤버십
        </h2>
        {membership && (
          <span
            className={
              membership.plan === "PLUS"
                ? "inline-flex items-center gap-1 rounded-full bg-[#1c1d22] px-2.5 py-0.5 text-xs font-semibold text-white"
                : "inline-flex items-center rounded-full bg-[#f1f1ee] px-2.5 py-0.5 text-xs font-semibold text-[#5c5e68]"
            }
          >
            {membership.plan === "PLUS" && <Crown aria-hidden className="size-3.5" />}
            {membership.plan}
          </span>
        )}
      </div>

      {!current && (
        <p className="mt-4 text-[13px] text-[#8a8c95]" role="status">
          멤버십 정보를 불러오는 중입니다.
        </p>
      )}

      {current?.error && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2">
          <p className="text-[13px] text-[#b0452f]" role="alert">
            {current.error}
          </p>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className="h-8 shrink-0 rounded-md border border-[#d8d8d4] bg-white px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
          >
            다시 시도
          </button>
        </div>
      )}

      {membership && (
        <>
          <p className="mt-3 text-[13px] text-[#5c5e68]">
            {membership.plan === "PLUS" && membership.plusEndsAt
              ? `PLUS 이용 중입니다. ${DATE_TIME.format(new Date(membership.plusEndsAt))}까지 이용할 수 있습니다.`
              : "FREE 등급입니다. 아래 횟수만큼 매일 AI 초안·첨삭을 사용할 수 있습니다."}
          </p>

          <ul className="mt-4 space-y-3.5">
            {membership.usage.map((item) => {
              const remaining = Math.max(item.limit - item.used, 0);
              const percent = item.limit > 0 ? Math.min((item.used / item.limit) * 100, 100) : 100;
              return (
                <li key={item.taskType}>
                  <div className="flex items-baseline justify-between text-[13px]">
                    <span className="font-semibold text-[#1c1d22]">
                      {TASK_LABELS[item.taskType]}
                    </span>
                    <span className="text-[#5c5e68]">
                      오늘 {item.used} / {item.limit}회 · 남은 {remaining}회
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#f1f1ee]"
                    role="progressbar"
                    aria-label={`${TASK_LABELS[item.taskType]} 오늘 사용량`}
                    aria-valuemin={0}
                    aria-valuemax={item.limit}
                    aria-valuenow={Math.min(item.used, item.limit)}
                  >
                    <div
                      className={remaining === 0 ? "h-full bg-[#b0452f]" : "h-full bg-[#1c1d22]"}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          <p className="mt-4 text-xs leading-5 text-[#8a8c95]">
            오늘 사용량은 한국 시간 0시({DATE_TIME.format(new Date(membership.resetsAt))})에
            초기화됩니다. AI 결과를 받은 요청과, AI가 답했지만 분량·형식 조건에 맞지 않아 실패한
            요청이 횟수에 포함됩니다. 연결 실패처럼 AI에 닿지 못한 요청은 포함되지 않습니다.
          </p>

          <Button asChild className="mt-4 h-9">
            <Link href={ROUTES.membership}>
              {membership.plan === "PLUS" ? "PLUS 이용권 연장" : "PLUS 이용권 구매"}
            </Link>
          </Button>
          <p className="mt-2 text-xs text-[#8a8c95]">테스트 결제이며 실제로 청구되지 않습니다.</p>
        </>
      )}

      <MembershipOrders memberId={memberId} onChanged={() => setReloadKey((key) => key + 1)} />
    </section>
  );
}
