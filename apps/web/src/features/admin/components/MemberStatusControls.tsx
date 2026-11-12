"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminErrorMessage } from "@/features/admin/api";
import { MEMBER_STATUS_LABEL, type MemberStatus } from "@/features/admin/member-api";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<MemberStatus, string> = {
  ACTIVE: "bg-[#f1f1ee] text-primary",
  SUSPENDED: "bg-[#fbeeea] text-[#b0452f]",
  WITHDRAWN: "bg-[#f1f1ee] text-[#5c5e68]",
};

export function MemberStatusBadge({ status, label }: { status: MemberStatus; label?: string }) {
  return (
    <span
      className={cn(
        "rounded px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        STATUS_STYLE[status],
      )}
    >
      {label ?? MEMBER_STATUS_LABEL[status]}
    </span>
  );
}

/**
 * 정지(사유 필수)와 해제(사유 선택) 버튼. 이용 중이면 정지, 정지면 해제만 보여 주고 탈퇴 회원은 아무것도 보여 주지 않는다.
 * 사유는 감사 로그에 남는다.
 */
export function MemberStatusControls({
  status,
  suspendLabel,
  unsuspendLabel,
  suspendPlaceholder,
  onSuspend,
  onUnsuspend,
}: {
  status: MemberStatus;
  suspendLabel: string;
  unsuspendLabel: string;
  suspendPlaceholder: string;
  onSuspend: (reason: string) => Promise<void>;
  onUnsuspend: (reason: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (status === "WITHDRAWN") return null;
  const suspending = status === "ACTIVE";

  const submit = async () => {
    setPending(true);
    setError("");
    try {
      await (suspending ? onSuspend(reason) : onUnsuspend(reason));
      setOpen(false);
      setReason("");
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  if (!open) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true);
          setError("");
        }}
      >
        {suspending ? `${suspendLabel}…` : `${unsuspendLabel}…`}
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Input
        aria-label={suspending ? `${suspendLabel} 사유` : `${unsuspendLabel} 사유`}
        value={reason}
        maxLength={500}
        autoFocus
        onChange={(event) => setReason(event.target.value)}
        placeholder={suspending ? suspendPlaceholder : "사유 (선택)"}
        className="h-8 w-56"
      />
      <Button
        variant={suspending ? "destructive" : "default"}
        size="sm"
        disabled={pending || (suspending && !reason.trim())}
        onClick={() => void submit()}
      >
        {suspending ? suspendLabel : unsuspendLabel}
      </Button>
      <Button variant="ghost" size="sm" disabled={pending} onClick={() => setOpen(false)}>
        취소
      </Button>
      {error && (
        <p role="alert" className="w-full text-right text-xs text-[#b0452f]">
          {error}
        </p>
      )}
    </div>
  );
}
