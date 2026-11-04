"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminErrorMessage } from "@/features/admin/api";
import { AdminPasswordForm } from "@/features/admin/components/AdminPasswordForm";
import { ADMIN_LEVEL_LABEL } from "@/features/admin/constants";
import {
  ADMIN_LOGIN_STATUS_LABEL,
  adminMeApi,
  describeBrowser,
  type AdminLogin,
  type AdminMe,
} from "@/features/admin/me-api";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

/** SC-38 관리자 내 계정: 내 정보, 비밀번호 변경, 최근 로그인 기록 (ADR-0086). */
export function AdminMyAccount() {
  const [me, setMe] = useState<AdminMe | null>(null);
  const [logins, setLogins] = useState<AdminLogin[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([adminMeApi.get(), adminMeApi.logins()]).then(
      ([profile, recent]) => {
        if (!active) return;
        setMe(profile);
        setLogins(recent);
      },
      (caught: unknown) => active && setError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="px-6 py-8">
      <h1 className="text-2xl font-bold text-navy">내 계정</h1>
      {error && (
        <p role="alert" className="mt-4 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded border border-[#e5e5e5] bg-white p-5">
          {me ? (
            <ProfileForm me={me} onSaved={setMe} />
          ) : (
            <p className="text-sm text-[#777]">불러오는 중…</p>
          )}
        </div>
        <div className="rounded border border-[#e5e5e5] bg-white p-5">
          <AdminPasswordForm mode="change" />
        </div>
      </div>
      <div className="mt-6 rounded border border-[#e5e5e5] bg-white p-5">
        <h2 className="text-lg font-bold text-navy">최근 로그인 기록</h2>
        <p className="mt-1 text-xs text-[#888]">
          최근 10건이에요. 모르는 로그인이 있으면 비밀번호를 바꿔 주세요.
        </p>
        {logins.length === 0 ? (
          <p className="mt-4 text-sm text-[#777]">기록이 없어요.</p>
        ) : (
          <ul className="mt-3">
            {logins.map((login, index) => (
              <li
                key={`${login.loggedInAt}-${index}`}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] py-2 text-sm last:border-b-0"
              >
                <span className="text-[#333]">{formatDateTime(login.loggedInAt)}</span>
                <span className="text-[#555]" title={login.browser ?? undefined}>
                  {describeBrowser(login.browser)}
                </span>
                <span
                  className={cn(
                    "rounded px-2 py-0.5 text-xs font-semibold",
                    login.status === "ACTIVE"
                      ? "bg-primary/10 text-primary"
                      : "bg-[#eee] text-[#666]",
                  )}
                >
                  {ADMIN_LOGIN_STATUS_LABEL[login.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** 소속·업무 연락처는 본인이 고치고, 실명은 비어 있을 때만 입력한다. */
function ProfileForm({ me, onSaved }: { me: AdminMe; onSaved: (me: AdminMe) => void }) {
  const [realName, setRealName] = useState("");
  const [department, setDepartment] = useState(me.department ?? "");
  const [workPhone, setWorkPhone] = useState(me.workPhone ?? "");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const needsRealName = me.realName === null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setError("");
    try {
      const saved = await adminMeApi.update({
        realName: needsRealName && realName.trim() ? realName.trim() : undefined,
        department: department.trim(),
        workPhone: workPhone.trim(),
      });
      onSaved(saved);
      setRealName("");
      setMessage("저장했어요.");
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-bold text-navy">내 정보</h2>
        <span className="rounded border border-navy/20 px-2 py-0.5 text-xs font-semibold text-navy">
          {ADMIN_LEVEL_LABEL[me.level]}
        </span>
      </div>
      <dl className="grid grid-cols-[88px_1fr] gap-y-2 text-sm">
        <dt className="text-[#888]">이메일</dt>
        <dd className="break-all text-[#333]">{me.email}</dd>
        <dt className="text-[#888]">표시 이름</dt>
        <dd className="text-[#333]">{me.nickname}</dd>
        {!needsRealName && (
          <>
            <dt className="text-[#888]">실명</dt>
            <dd className="text-[#333]">
              {me.realName}
              <span className="ml-2 text-xs text-[#888]">(수정은 최고 관리자에게 요청)</span>
            </dd>
          </>
        )}
        <dt className="text-[#888]">발급</dt>
        <dd className="text-[#333]">{formatDateTime(me.createdAt)}</dd>
      </dl>
      {needsRealName && (
        <label className="block space-y-1 text-sm font-medium text-[#333]">
          <span>실명 (한 번만 입력할 수 있어요)</span>
          <Input
            value={realName}
            maxLength={50}
            onChange={(event) => setRealName(event.target.value)}
            placeholder="홍길동"
          />
        </label>
      )}
      <label className="block space-y-1 text-sm font-medium text-[#333]">
        <span>소속·직무</span>
        <Input
          value={department}
          maxLength={100}
          required
          onChange={(event) => setDepartment(event.target.value)}
          placeholder="운영팀 매니저"
        />
      </label>
      <label className="block space-y-1 text-sm font-medium text-[#333]">
        <span>
          업무 연락처 <span className="font-normal text-[#888]">(선택)</span>
        </span>
        <Input
          type="tel"
          value={workPhone}
          maxLength={30}
          onChange={(event) => setWorkPhone(event.target.value)}
          placeholder="02-1234-5678"
        />
      </label>
      {error && (
        <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="rounded bg-mint/20 px-3 py-2 text-sm text-navy">
          {message}
        </p>
      )}
      <Button type="submit" disabled={pending || !department.trim()}>
        {pending ? "저장 중…" : "저장"}
      </Button>
    </form>
  );
}
