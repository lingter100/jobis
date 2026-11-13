"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Plus, ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { adminErrorMessage } from "@/features/admin/api";
import {
  MemberStatusBadge,
  MemberStatusControls,
} from "@/features/admin/components/MemberStatusControls";
import { ADMIN_LEVEL_LABEL } from "@/features/admin/constants";
import {
  adminAccountApi,
  type AdminAccount,
  type IssuedAdminAccount,
} from "@/features/admin/member-api";
import type { AdminLevel } from "@/features/auth/api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { formatDateTime } from "@/lib/date";

/**
 * SC-39 관리자 계정 관리 (ADR-0072·0090). 최고 관리자만 쓴다. 발급하면 초기 비밀번호를 한 번만 보여 준다.
 * 일시적인 권한 회수는 이용 중지, 퇴사·자격 상실은 해지(되돌릴 수 없음)로 한다. 본인 계정과 마지막 최고 관리자는
 * 이용 중지·해지·권한 변경할 수 없다.
 */
export function AdminAccountManager() {
  const { user } = useAuth();
  if (user?.adminLevel !== "SUPER") return <SuperOnlyNotice />;
  return <AdminAccountList myId={user.id} />;
}

function SuperOnlyNotice() {
  return (
    <section className="flex flex-col items-center px-6 py-20 text-center">
      <ShieldAlert aria-hidden className="size-10 text-mint" />
      <h1 className="mt-4 text-[15px] font-semibold text-navy">최고 관리자만 쓸 수 있어요</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        관리자 계정 발급·권한 변경·해지는 최고 관리자에게 요청해 주세요.
      </p>
    </section>
  );
}

function AdminAccountList({ myId }: { myId: number }) {
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [listError, setListError] = useState("");
  const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);
  const [issued, setIssued] = useState<IssuedAdminAccount | null>(null);
  const [revoking, setRevoking] = useState<AdminAccount | null>(null);
  const [editing, setEditing] = useState<AdminAccount | null>(null);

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

  const changeLevel = async (account: AdminAccount, level: AdminLevel) => {
    setRowError(null);
    try {
      await adminAccountApi.changeLevel(account.id, level);
      await reload();
    } catch (caught) {
      setRowError({ id: account.id, message: adminErrorMessage(caught) });
    }
  };

  // 서버도 막지만, 이용 중인 최고 관리자가 한 명뿐이면 그 계정의 버튼을 미리 끈다.
  const activeSuperCount = accounts.filter(
    (account) => account.status === "ACTIVE" && account.level === "SUPER",
  ).length;

  return (
    <section className="px-6 py-8">
      <h1 className="text-[15px] font-semibold text-navy">관리자 계정 관리</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        발급한 계정은 운영자로 시작하고 첫 로그인 때 비밀번호를 바꿔야 해요. 이용 중지는 다시 사용할
        수 있고, 해지는 되돌릴 수 없어요. 이용 중지·해지한 계정은 바로 로그아웃돼요.
      </p>

      <IssueForm
        onIssued={async (result) => {
          setIssued(result);
          await reload();
        }}
      />
      {issued && <IssuedNotice issued={issued} onClose={() => setIssued(null)} />}

      <div className="mt-6 rounded border border-[#ececea] bg-white">
        {listError && (
          <p role="alert" className="px-4 py-3 text-sm text-[#b0452f]">
            {listError}
          </p>
        )}
        <ul>
          {accounts.map((account) => {
            const self = account.id === myId;
            const lastSuper =
              account.status === "ACTIVE" && account.level === "SUPER" && activeSuperCount <= 1;
            const locked = self || lastSuper;
            return (
              <li
                key={account.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0ee] px-4 py-3 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    {account.status === "REVOKED" ? (
                      <span className="rounded bg-[#f1f1ee] px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-[#5c5e68]">
                        해지됨
                      </span>
                    ) : (
                      <MemberStatusBadge
                        status={account.status}
                        label={account.status === "SUSPENDED" ? "이용 중지" : undefined}
                      />
                    )}
                    <span className="rounded border border-[#ececea] px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-navy">
                      {ADMIN_LEVEL_LABEL[account.level]}
                    </span>
                    <span className="font-medium text-[#1c1d22]">{account.nickname}</span>
                    <span className="text-sm break-all text-[#5c5e68]">{account.email}</span>
                    {self && <span className="text-xs text-primary">내 계정</span>}
                  </p>
                  <p className="mt-1 text-sm text-[#5c5e68]">
                    {[account.realName ?? "실명 미입력", account.department, account.workPhone]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p className="mt-1 text-xs text-[#8a8c95]">
                    발급 {formatDateTime(account.createdAt)}
                    {account.revokedAt && ` · 해지 ${formatDateTime(account.revokedAt)}`}
                  </p>
                  {rowError?.id === account.id && (
                    <p role="alert" className="mt-1 text-xs text-[#b0452f]">
                      {rowError.message}
                    </p>
                  )}
                </div>
                {account.status !== "REVOKED" && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <NativeSelect
                      size="sm"
                      aria-label={`${account.nickname} 권한`}
                      value={account.level}
                      disabled={locked}
                      title={
                        self
                          ? "본인 권한은 바꿀 수 없어요."
                          : lastSuper
                            ? "최고 관리자는 최소 1명이 있어야 해요."
                            : undefined
                      }
                      onChange={(event) =>
                        void changeLevel(account, event.target.value as AdminLevel)
                      }
                    >
                      <NativeSelectOption value="SUPER">
                        {ADMIN_LEVEL_LABEL.SUPER}
                      </NativeSelectOption>
                      <NativeSelectOption value="OPERATOR">
                        {ADMIN_LEVEL_LABEL.OPERATOR}
                      </NativeSelectOption>
                    </NativeSelect>
                    {!self && (
                      <Button variant="outline" size="sm" onClick={() => setEditing(account)}>
                        프로필 수정…
                      </Button>
                    )}
                    {!locked && (
                      <>
                        <MemberStatusControls
                          status={account.status}
                          suspendLabel="이용 중지"
                          unsuspendLabel="다시 사용"
                          suspendPlaceholder="중지 사유 (예: 휴직)"
                          onSuspend={async (reason) => {
                            await adminAccountApi.suspend(account.id, reason);
                            await reload();
                          }}
                          onUnsuspend={async (reason) => {
                            await adminAccountApi.unsuspend(account.id, reason);
                            await reload();
                          }}
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-[#b0452f]"
                          onClick={() => setRevoking(account)}
                        >
                          해지…
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {editing && (
        <ProfileDialog
          account={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
      <RevokeDialog
        account={revoking}
        onClose={() => setRevoking(null)}
        onRevoked={async () => {
          setRevoking(null);
          await reload();
        }}
      />
    </section>
  );
}

/** 최고 관리자가 다른 관리자의 실명·소속·업무 연락처를 고친다. 바뀐 실명·소속은 감사 로그에 남는다. */
function ProfileDialog({
  account,
  onClose,
  onSaved,
}: {
  account: AdminAccount;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [realName, setRealName] = useState(account.realName ?? "");
  const [department, setDepartment] = useState(account.department ?? "");
  const [workPhone, setWorkPhone] = useState(account.workPhone ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await adminAccountApi.updateProfile(account.id, {
        realName: realName.trim(),
        department: department.trim(),
        workPhone: workPhone.trim(),
      });
      await onSaved();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent
        showCloseButton={!pending}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>프로필 수정</DialogTitle>
          <DialogDescription>{`${account.nickname}(${account.email})`}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={submit}>
          <label className="block space-y-1 text-sm font-medium text-[#1c1d22]">
            <span>실명</span>
            <Input
              value={realName}
              maxLength={50}
              required
              onChange={(event) => setRealName(event.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm font-medium text-[#1c1d22]">
            <span>소속·직무</span>
            <Input
              value={department}
              maxLength={100}
              required
              onChange={(event) => setDepartment(event.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm font-medium text-[#1c1d22]">
            <span>
              업무 연락처 <span className="font-normal text-[#8a8c95]">(선택)</span>
            </span>
            <Input
              type="tel"
              value={workPhone}
              maxLength={30}
              onChange={(event) => setWorkPhone(event.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              취소
            </Button>
            <Button type="submit" disabled={pending || !realName.trim() || !department.trim()}>
              {pending ? "저장 중…" : "저장"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 해지는 되돌릴 수 없어 사유를 받고 한 번 더 확인한다. */
function RevokeDialog({
  account,
  onClose,
  onRevoked,
}: {
  account: AdminAccount | null;
  onClose: () => void;
  onRevoked: () => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const close = () => {
    if (pending) return;
    setReason("");
    setError("");
    onClose();
  };

  const submit = async () => {
    if (!account) return;
    setPending(true);
    setError("");
    try {
      await adminAccountApi.revoke(account.id, reason);
      setReason("");
      await onRevoked();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={account !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={!pending}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>관리자 계정을 해지할까요?</DialogTitle>
          <DialogDescription>
            {`${account?.nickname ?? ""}(${account?.email ?? ""}) 계정은 바로 로그아웃되고 다시 사용할 수 없어요. 퇴사·자격 상실처럼 되돌릴 일이 없을 때만 해지하고, 잠시 막을 때는 이용 중지를 써 주세요.`}
          </DialogDescription>
        </DialogHeader>
        <Input
          aria-label="해지 사유"
          value={reason}
          maxLength={500}
          autoFocus
          onChange={(event) => setReason(event.target.value)}
          placeholder="해지 사유 (예: 퇴사)"
        />
        {error && (
          <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={pending} onClick={close}>
            취소
          </Button>
          <Button
            variant="destructive"
            disabled={pending || !reason.trim()}
            onClick={() => void submit()}
          >
            {pending ? "해지하는 중…" : "해지"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function IssueForm({ onIssued }: { onIssued: (issued: IssuedAdminAccount) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [realName, setRealName] = useState("");
  const [department, setDepartment] = useState("");
  const [workPhone, setWorkPhone] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const reset = () => {
    setEmail("");
    setName("");
    setRealName("");
    setDepartment("");
    setWorkPhone("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await adminAccountApi.issue({
        email: email.trim(),
        name: name.trim(),
        realName: realName.trim(),
        department: department.trim(),
        workPhone,
      });
      reset();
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

  const ready = email.trim() && name.trim().length >= 2 && realName.trim() && department.trim();

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-6 space-y-3 rounded border border-[#ececea] bg-white p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium text-[#1c1d22]">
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
        <label className="space-y-1 text-sm font-medium text-[#1c1d22]">
          <span>표시 이름 (화면에 보이는 이름)</span>
          <Input
            value={name}
            minLength={2}
            maxLength={30}
            required
            onChange={(event) => setName(event.target.value)}
            placeholder="운영 담당"
          />
        </label>
        <label className="space-y-1 text-sm font-medium text-[#1c1d22]">
          <span>실명</span>
          <Input
            value={realName}
            maxLength={50}
            required
            onChange={(event) => setRealName(event.target.value)}
            placeholder="홍길동"
          />
        </label>
        <label className="space-y-1 text-sm font-medium text-[#1c1d22]">
          <span>소속·직무</span>
          <Input
            value={department}
            maxLength={100}
            required
            onChange={(event) => setDepartment(event.target.value)}
            placeholder="운영팀 매니저"
          />
        </label>
        <label className="space-y-1 text-sm font-medium text-[#1c1d22]">
          <span>
            업무 연락처 <span className="font-normal text-[#8a8c95]">(선택)</span>
          </span>
          <Input
            type="tel"
            value={workPhone}
            maxLength={30}
            onChange={(event) => setWorkPhone(event.target.value)}
            placeholder="02-1234-5678"
          />
        </label>
      </div>
      <p className="text-xs text-[#8a8c95]">새 계정은 운영자 권한으로 발급돼요.</p>
      {error && (
        <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending || !ready}>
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
    <div role="status" className="mt-4 rounded border border-[#ececea] bg-[#f6f6f4] p-4">
      <p className="text-sm font-semibold text-[#5c5e68]">
        {issued.email} 계정을 발급했어요. 초기 비밀번호는 지금만 볼 수 있어요.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded border border-[#ececea] bg-white px-3 py-1.5 font-mono text-sm text-[#1c1d22]">
          {issued.initialPassword}
        </code>
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? "복사했어요" : "복사"}
        </Button>
      </div>
      <p className="mt-2 text-xs text-[#5c5e68]">
        안전한 경로로 본인에게만 전달해 주세요. 첫 로그인 때 새 비밀번호로 바꿔야 해요.
      </p>
      <Button variant="ghost" size="sm" className="mt-2" onClick={onClose}>
        전달했어요, 닫기
      </Button>
    </div>
  );
}
