"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Crown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminErrorMessage } from "@/features/admin/api";
import {
  PERIOD_SOURCE_LABEL,
  PERIOD_STATE_LABEL,
  REVOKE_REASON_LABEL,
  adminMembershipApi,
  type AdminMemberMembership,
  type MembershipPeriod,
} from "@/features/admin/membership-api";
import { ORDER_STATUS_LABELS } from "@/features/membership/api";
import { WON } from "@/features/membership/format";
import { formatDateTime } from "@/lib/date";

const STATE_STYLE: Record<MembershipPeriod["state"], string> = {
  ACTIVE: "bg-primary/10 text-primary",
  SCHEDULED: "bg-navy/10 text-navy",
  ENDED: "bg-[#f2f4f7] text-[#666]",
  REVOKED: "bg-red-50 text-red-700",
};

/**
 * SC-29 회원 상세의 멤버십 (WF-ADM-12, ADR-0149 결정 8). 등급·만료일·이용 기간·결제 내역을 보여 주고, 결제 없이 PLUS 기간을
 * 부여하거나 관리자 부여분을 회수한다. 결제한 기간은 환불로만 회수되므로 회수 버튼을 두지 않는다. 부여·회수는 감사 로그에 남는다.
 */
export function AdminMembershipCard({ memberId }: { memberId: number }) {
  const [data, setData] = useState<{ memberId: number; value: AdminMemberMembership } | null>(null);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    try {
      setData({ memberId, value: await adminMembershipApi.detail(memberId) });
      setError("");
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  }, [memberId]);

  useEffect(() => {
    let active = true;
    adminMembershipApi.detail(memberId).then(
      (value) => active && setData({ memberId, value }),
      (caught: unknown) => active && setError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [memberId]);

  const membership = data?.memberId === memberId ? data.value : null;

  return (
    <div className="rounded border border-[#e5e5e5] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-navy">멤버십</h2>
        {membership && (
          <span
            className={
              membership.plan === "PLUS"
                ? "inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-sm font-semibold text-primary"
                : "rounded bg-[#f2f4f7] px-2 py-0.5 text-sm font-semibold text-[#555]"
            }
          >
            {membership.plan === "PLUS" && <Crown aria-hidden className="size-4" />}
            {membership.plan}
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {!membership && !error && <p className="mt-3 text-sm text-[#777]">불러오는 중…</p>}

      {membership && (
        <>
          <p className="mt-2 text-sm text-[#555]">
            {membership.plan === "PLUS" && membership.plusEndsAt
              ? `${formatDateTime(membership.plusEndsAt)}까지 PLUS`
              : "FREE 등급이에요."}
          </p>

          <GrantForm memberId={memberId} onDone={reload} />

          <h3 className="mt-6 text-sm font-bold text-[#333]">
            이용 기간 <span className="font-normal text-[#888]">{membership.periods.length}건</span>
          </h3>
          {membership.periods.length === 0 ? (
            <p className="py-3 text-sm text-[#777]">이용 기간이 없어요.</p>
          ) : (
            <ul className="mt-1">
              {membership.periods.map((period) => (
                <PeriodRow key={period.id} memberId={memberId} period={period} onDone={reload} />
              ))}
            </ul>
          )}

          <h3 className="mt-6 text-sm font-bold text-[#333]">
            결제 내역 <span className="font-normal text-[#888]">{membership.orders.length}건</span>
          </h3>
          <p className="text-xs text-[#888]">모든 결제는 테스트 결제이며 실제로 청구되지 않아요.</p>
          {membership.orders.length === 0 ? (
            <p className="py-3 text-sm text-[#777]">결제 내역이 없어요.</p>
          ) : (
            <ul className="mt-1">
              {membership.orders.map((order) => (
                <li
                  key={order.orderId}
                  className="flex flex-wrap items-center gap-2 border-b border-[#f0f0f0] py-2 text-sm last:border-b-0"
                >
                  <span className="text-[#333]">{order.orderName}</span>
                  {order.testPayment && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">
                      테스트 결제
                    </span>
                  )}
                  <span className="text-[#555]">{WON.format(order.amount)}원</span>
                  <span className="ml-auto text-xs text-[#777]">
                    {ORDER_STATUS_LABELS[order.status]} ·{" "}
                    {formatDateTime(order.approvedAt ?? order.createdAt)}
                    {order.method && ` · ${order.method}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function GrantForm({ memberId, onDone }: { memberId: number; onDone: () => Promise<void> }) {
  const [days, setDays] = useState("30");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setMessage(null);
    try {
      const period = await adminMembershipApi.grant(memberId, Number(days), reason);
      setReason("");
      setMessage({
        error: false,
        text: `${formatDateTime(period.startsAt)}부터 ${formatDateTime(period.endsAt)}까지 부여했어요.`,
      });
      await onDone();
    } catch (caught) {
      setMessage({ error: true, text: adminErrorMessage(caught) });
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-4 rounded bg-[#fafafa] p-3">
      <p className="text-sm font-semibold text-[#333]">PLUS 기간 부여</p>
      <p className="text-xs text-[#888]">
        결제 없이 부여하며, 이미 PLUS면 남은 기간 뒤에 이어 붙어요.
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="text-sm text-[#333]">
          <span className="block text-xs text-[#666]">일수 (1~365)</span>
          <Input
            type="number"
            min={1}
            max={365}
            required
            value={days}
            onChange={(event) => setDays(event.target.value)}
            className="h-9 w-24"
          />
        </label>
        <label className="min-w-[200px] flex-1 text-sm text-[#333]">
          <span className="block text-xs text-[#666]">사유 (감사 로그에 남아요)</span>
          <Input
            required
            maxLength={500}
            value={reason}
            placeholder="예: 이벤트 당첨"
            onChange={(event) => setReason(event.target.value)}
            className="h-9"
          />
        </label>
        <Button type="submit" disabled={pending || !reason.trim()}>
          {pending ? "부여 중…" : "부여"}
        </Button>
      </div>
      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={`mt-2 text-sm ${message.error ? "text-red-700" : "text-primary"}`}
        >
          {message.text}
        </p>
      )}
    </form>
  );
}

function PeriodRow({
  memberId,
  period,
  onDone,
}: {
  memberId: number;
  period: MembershipPeriod;
  onDone: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const revocable =
    period.source === "ADMIN" && (period.state === "ACTIVE" || period.state === "SCHEDULED");

  const revoke = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await adminMembershipApi.revoke(memberId, period.id, reason);
      setOpen(false);
      setReason("");
      await onDone();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <li className="border-b border-[#f0f0f0] py-2 text-sm last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATE_STYLE[period.state]}`}>
          {PERIOD_STATE_LABEL[period.state]}
        </span>
        <span className="text-[#333]">{PERIOD_SOURCE_LABEL[period.source]}</span>
        <span className="text-[#555]">
          {formatDateTime(period.startsAt)} ~ {formatDateTime(period.endsAt)}
        </span>
        <span className="text-xs text-[#888]">AI 요청 {period.aiRequestCount}회</span>
        {revocable && !open && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="ml-auto"
            onClick={() => setOpen(true)}
          >
            회수
          </Button>
        )}
      </div>
      {period.revokedAt && (
        <p className="mt-0.5 text-xs text-red-700">
          {period.revokeReason ? REVOKE_REASON_LABEL[period.revokeReason] : "회수"}{" "}
          {formatDateTime(period.revokedAt)}
        </p>
      )}
      {open && (
        <form onSubmit={revoke} className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            required
            maxLength={500}
            value={reason}
            placeholder="회수 사유 (감사 로그에 남아요)"
            onChange={(event) => setReason(event.target.value)}
            className="h-8 min-w-[200px] flex-1"
          />
          <Button
            type="submit"
            size="sm"
            variant="destructive"
            disabled={pending || !reason.trim()}
          >
            {pending ? "회수 중…" : "회수 확인"}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
            취소
          </Button>
          {error && (
            <p role="alert" className="w-full text-xs text-red-700">
              {error}
            </p>
          )}
        </form>
      )}
    </li>
  );
}
