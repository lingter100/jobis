"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminErrorMessage } from "@/features/admin/api";
import {
  MemberStatusBadge,
  MemberStatusControls,
} from "@/features/admin/components/MemberStatusControls";
import {
  adminAccountApi,
  adminMemberApi,
  type AdminAccount,
  type IssuedAdminAccount,
} from "@/features/admin/member-api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { formatDateTime } from "@/lib/date";

/**
 * SC-39 관리자 계정 관리 (ADR-0072). 발급하면 초기 비밀번호를 한 번만 보여 준다. 권한 회수는 이용 중지로 하고,
 * 다시 쓰게 할 때는 회원 정지 해제 API를 쓴다. 본인 계정은 중지할 수 없다.
 */
export function AdminAccountManager() {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [listError, setListError] = useState("");
  const [issued, setIssued] = useState<IssuedAdminAccount | null>(null);

  useEffect(() => {
    let active = true;
    adminAccountApi.list().then(
      (result) => active && setAccounts(result),
      (caught: unknown) => active && setListError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, []);

  const reload = async () => {
    try {
      setAccounts(await adminAccountApi.list());
      setListError("");
    } catch (caught) {
      setListError(adminErrorMessage(caught));
    }
  };

  return (
    <section className="px-6 py-8">
      <h1 className="text-2xl font-bold text-navy">관리자 계정 관리</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        발급한 계정은 첫 로그인 때 비밀번호를 바꿔야 해요. 이용 중지한 계정은 바로 로그아웃돼요.
      </p>

      <IssueForm
        onIssued={async (result) => {
          setIssued(result);
          await reload();
        }}
      />
      {issued && <IssuedNotice issued={issued} onClose={() => setIssued(null)} />}

      <div className="mt-6 rounded border border-[#e5e5e5] bg-white">
        {listError && (
          <p role="alert" className="px-4 py-3 text-sm text-red-700">
            {listError}
          </p>
        )}
        <ul>
          {accounts.map((account) => {
            const self = account.id === user?.id;
            return (
              <li
                key={account.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-4 py-3 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <MemberStatusBadge
                      status={account.status}
                      label={account.status === "SUSPENDED" ? "이용 중지" : undefined}
                    />
                    <span className="font-medium text-[#222]">{account.nickname}</span>
                    <span className="text-sm break-all text-[#555]">{account.email}</span>
                    {self && <span className="text-xs text-primary">내 계정</span>}
                  </p>
                  <p className="mt-1 text-xs text-[#888]">
                    발급 {formatDateTime(account.createdAt)}
                  </p>
                </div>
                {!self && (
                  <MemberStatusControls
                    status={account.status}
                    suspendLabel="이용 중지"
                    unsuspendLabel="다시 사용"
                    suspendPlaceholder="중지 사유 (예: 담당 종료)"
                    onSuspend={async (reason) => {
                      await adminAccountApi.suspend(account.id, reason);
                      await reload();
                    }}
                    onUnsuspend={async (reason) => {
                      await adminMemberApi.unsuspend(account.id, reason);
                      await reload();
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function IssueForm({ onIssued }: { onIssued: (issued: IssuedAdminAccount) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await adminAccountApi.issue(email.trim(), name.trim());
      setEmail("");
      setName("");
      setOpen(false);
      await onIssued(result);
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  if (!open) {
    return (
      <Button className="mt-6" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        관리자 계정 발급
      </Button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-6 space-y-3 rounded border border-[#e5e5e5] bg-white p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium text-[#333]">
          <span>이메일 (로그인 아이디)</span>
          <Input
            type="email"
            value={email}
            maxLength={255}
            required
            onChange={(event) => setEmail(event.target.value)}
            placeholder="staff@example.com"
          />
        </label>
        <label className="space-y-1 text-sm font-medium text-[#333]">
          <span>이름</span>
          <Input
            value={name}
            minLength={2}
            maxLength={30}
            required
            onChange={(event) => setName(event.target.value)}
            placeholder="운영 담당"
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending || !email.trim() || name.trim().length < 2}>
          {pending ? "발급하는 중..." : "발급"}
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          취소
        </Button>
      </div>
    </form>
  );
}

/** 초기 비밀번호는 서버에 해시만 남아 이 화면을 닫으면 다시 볼 수 없다. */
function IssuedNotice({ issued, onClose }: { issued: IssuedAdminAccount; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issued.initialPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div role="status" className="mt-4 rounded border border-amber-300 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-amber-900">
        {issued.email} 계정을 발급했어요. 초기 비밀번호는 지금만 볼 수 있어요.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded border border-amber-200 bg-white px-3 py-1.5 font-mono text-base text-[#222]">
          {issued.initialPassword}
        </code>
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? "복사했어요" : "복사"}
        </Button>
      </div>
      <p className="mt-2 text-xs text-amber-900">
        안전한 경로로 본인에게만 전달해 주세요. 첫 로그인 때 새 비밀번호로 바꿔야 해요.
      </p>
      <Button variant="ghost" size="sm" className="mt-2" onClick={onClose}>
        전달했어요, 닫기
      </Button>
    </div>
  );
}
