"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { adminErrorMessage } from "@/features/admin/api";
import {
  SANCTION_LABEL,
  SANCTION_TYPES,
  adminMemberApi,
  type AdminMember,
  type SanctionType,
} from "@/features/admin/member-api";
import { formatDateTime } from "@/lib/date";

/** 정지 상태 한 줄 요약. 정지가 아니면 null. */
export function suspensionLabel(member: AdminMember): string | null {
  if (member.status !== "SUSPENDED") return null;
  return member.suspendedUntil ? `${formatDateTime(member.suspendedUntil)}까지 정지` : "영구 정지";
}

const SANCTION_HINT: Record<SanctionType, string> = {
  WARNING: "기록만 남고 이용은 제한하지 않아요.",
  SUSPEND_3D: "3일 뒤 자동으로 해제돼요. 정지 중이면 지금부터 다시 계산해요.",
  SUSPEND_7D: "7일 뒤 자동으로 해제돼요. 정지 중이면 지금부터 다시 계산해요.",
  SUSPEND_30D: "30일 뒤 자동으로 해제돼요. 정지 중이면 지금부터 다시 계산해요.",
  PERMANENT: "직접 해제할 때까지 로그인할 수 없어요.",
};

/**
 * 회원 제재(경고·기간 정지·영구 정지)와 정지 해제 (WF-ADM-08, ADR-0087). 정지하면 바로 로그아웃되고 신고 접수된 글·댓글이 숨겨진다.
 * 영구 정지 중에는 경고만 줄 수 있고, 다른 정지는 해제한 뒤 준다. 사유는 감사 로그와 제재 이력에 남는다.
 */
export function MemberSanctionControls({
  member,
  onChange,
}: {
  member: AdminMember;
  onChange: (member: AdminMember) => void;
}) {
  const [mode, setMode] = useState<"sanction" | "release" | null>(null);
  const [type, setType] = useState<SanctionType>("WARNING");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (member.status === "WITHDRAWN") return null;
  const permanent = member.status === "SUSPENDED" && member.suspendedUntil === null;
  const types = permanent ? (["WARNING"] as SanctionType[]) : SANCTION_TYPES;

  const close = () => {
    setMode(null);
    setReason("");
    setError("");
  };

  const submit = async () => {
    setPending(true);
    setError("");
    try {
      onChange(
        mode === "release"
          ? await adminMemberApi.unsuspend(member.id, reason)
          : await adminMemberApi.suspend(member.id, type, reason),
      );
      close();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  if (mode === null) {
    return (
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setType(types[0]);
            setMode("sanction");
          }}
        >
          제재…
        </Button>
        {member.status === "SUSPENDED" && (
          <Button variant="outline" size="sm" onClick={() => setMode("release")}>
            정지 해제…
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex max-w-md flex-wrap items-center justify-end gap-2">
      {mode === "sanction" && (
        <NativeSelect
          size="sm"
          aria-label="제재 종류"
          value={type}
          onChange={(event) => setType(event.target.value as SanctionType)}
        >
          {types.map((value) => (
            <NativeSelectOption key={value} value={value}>
              {SANCTION_LABEL[value]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      <Input
        aria-label={mode === "release" ? "해제 사유" : "제재 사유"}
        value={reason}
        maxLength={500}
        autoFocus
        onChange={(event) => setReason(event.target.value)}
        placeholder={
          mode === "release" ? "해제 사유 (선택)" : "회원에게 보이는 제재 사유 (예: 광고 도배)"
        }
        className="h-8 w-52"
      />
      <Button
        variant={mode === "sanction" && type !== "WARNING" ? "destructive" : "default"}
        size="sm"
        disabled={pending || (mode === "sanction" && !reason.trim())}
        onClick={() => void submit()}
      >
        {mode === "release" ? "해제" : SANCTION_LABEL[type]}
      </Button>
      <Button variant="ghost" size="sm" disabled={pending} onClick={close}>
        취소
      </Button>
      <p className="w-full text-right text-xs text-[#8a8c95]">
        {mode === "release"
          ? "바로 다시 로그인할 수 있어요. 숨긴 글·댓글은 자동으로 복구되지 않아요."
          : permanent
            ? "영구 정지 중이에요. 다른 정지는 해제한 뒤 줄 수 있어요."
            : SANCTION_HINT[type]}
      </p>
      {mode === "sanction" && type !== "WARNING" && (
        <p className="w-full text-right text-xs text-[#8a8c95]">
          사유는 회원의 로그인 화면에 그대로 보여요.
        </p>
      )}
      {error && (
        <p role="alert" className="w-full text-right text-xs text-[#b0452f]">
          {error}
        </p>
      )}
    </div>
  );
}
