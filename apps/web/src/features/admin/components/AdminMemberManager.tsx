"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { adminErrorMessage } from "@/features/admin/api";
import {
  MemberStatusBadge,
  MemberStatusControls,
} from "@/features/admin/components/MemberStatusControls";
import {
  adminMemberApi,
  type AdminMember,
  type AdminMemberPage,
  type MemberStatus,
} from "@/features/admin/member-api";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

const STATUS_TABS: { label: string; value: MemberStatus | null }[] = [
  { label: "전체", value: null },
  { label: "이용 중", value: "ACTIVE" },
  { label: "정지", value: "SUSPENDED" },
  { label: "탈퇴", value: "WITHDRAWN" },
];

/**
 * SC-29 회원 관리 (WF-ADM-08). 일반 회원만 검색하고 정지·해제한다. 관리자 계정은 관리자 계정 화면에서 다룬다.
 * 신고 관리에서 `?memberId=`로 넘어오면 그 회원을 위에 따로 보여 준다.
 */
export function AdminMemberManager() {
  const searchParams = useSearchParams();
  const focusId = Number(searchParams.get("memberId")) || null;

  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<MemberStatus | null>(null);
  const [items, setItems] = useState<AdminMember[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [listError, setListError] = useState("");

  const applyPage = useCallback((nextPage: number, result: AdminMemberPage) => {
    setItems((current) => (nextPage === 0 ? result.items : [...current, ...result.items]));
    setPage(nextPage);
    setHasNext(result.hasNext);
    setListError("");
  }, []);

  useEffect(() => {
    let active = true;
    adminMemberApi.list(0, query, status).then(
      (result) => active && applyPage(0, result),
      (caught: unknown) => active && setListError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [applyPage, query, status]);

  const loadPage = async (nextPage: number) => {
    try {
      applyPage(nextPage, await adminMemberApi.list(nextPage, query, status));
    } catch (caught) {
      setListError(adminErrorMessage(caught));
    }
  };

  /** 정지·해제 결과로 행을 바꾼다. 필터와 달라진 행은 다음 조회 때 빠진다. */
  const updateRow = (member: AdminMember) =>
    setItems((current) => current.map((item) => (item.id === member.id ? member : item)));

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setQuery(draft.trim());
  };

  return (
    <section className="px-6 py-8">
      <h1 className="text-2xl font-bold text-navy">회원 관리</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        정지된 회원은 바로 로그아웃되고 다시 로그인할 수 없어요. 이력·자소서 같은 개인 자료는 볼 수
        없어요.
      </p>

      {focusId !== null && <FocusedMember key={focusId} id={focusId} onChange={updateRow} />}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="상태">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.label}
              type="button"
              role="tab"
              aria-selected={status === tab.value}
              onClick={() => setStatus(tab.value)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm",
                status === tab.value
                  ? "border-navy bg-navy text-white"
                  : "border-[#ddd] bg-white text-[#555] hover:bg-ivory",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <form onSubmit={handleSearch} className="flex gap-2" role="search">
          <Input
            aria-label="이메일 또는 닉네임"
            value={draft}
            maxLength={100}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="이메일 또는 닉네임"
            className="w-64"
          />
          <Button type="submit" variant="outline">
            <Search aria-hidden />
            검색
          </Button>
        </form>
      </div>

      <div className="mt-4 rounded border border-[#e5e5e5] bg-white">
        {listError && (
          <p role="alert" className="px-4 py-3 text-sm text-red-700">
            {listError}
          </p>
        )}
        {!listError && items.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-[#777]">해당하는 회원이 없어요.</p>
        )}
        <ul>
          {items.map((member) => (
            <li key={member.id} className="border-b border-[#f0f0f0] last:border-b-0">
              <MemberRow member={member} onChange={updateRow} />
            </li>
          ))}
        </ul>
        {hasNext && (
          <div className="border-t border-[#e5e5e5] p-3 text-center">
            <Button variant="outline" size="sm" onClick={() => void loadPage(page + 1)}>
              더 보기
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function MemberRow({
  member,
  onChange,
}: {
  member: AdminMember;
  onChange: (member: AdminMember) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <MemberStatusBadge status={member.status} />
          <span className="font-medium text-[#222]">{member.nickname}</span>
          <span className="text-sm break-all text-[#555]">{member.email}</span>
          {member.role === "ADMIN" && (
            <span className="rounded bg-navy px-2 py-0.5 text-xs text-white">관리자</span>
          )}
        </p>
        <p className="mt-1 text-xs text-[#888]">
          회원 #{member.id} · 가입 {formatDateTime(member.createdAt)}
          {member.suspendedAt && ` · 정지 ${formatDateTime(member.suspendedAt)}`}
        </p>
        {member.suspendReason && (
          <p className="mt-1 text-xs text-red-700">정지 사유: {member.suspendReason}</p>
        )}
      </div>
      {member.role === "ADMIN" && member.status === "ACTIVE" ? (
        <Link href={ROUTES.adminAccounts} className="text-sm text-primary underline">
          관리자 계정 화면에서 관리
        </Link>
      ) : (
        <MemberStatusControls
          status={member.status}
          suspendLabel="이용 정지"
          unsuspendLabel="정지 해제"
          suspendPlaceholder="정지 사유 (예: 광고 도배)"
          onSuspend={async (reason) => onChange(await adminMemberApi.suspend(member.id, reason))}
          onUnsuspend={async (reason) =>
            onChange(await adminMemberApi.unsuspend(member.id, reason))
          }
        />
      )}
    </div>
  );
}

/** 신고 관리에서 넘어온 회원. 목록 필터와 관계없이 보여 준다. */
function FocusedMember({ id, onChange }: { id: number; onChange: (member: AdminMember) => void }) {
  const [member, setMember] = useState<AdminMember | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    adminMemberApi.get(id).then(
      (result) => active && setMember(result),
      (caught: unknown) => active && setError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <div className="mt-6 rounded border border-navy/30 bg-ivory">
      <div className="flex items-center justify-between border-b border-navy/10 px-4 py-2">
        <p className="text-sm font-semibold text-navy">선택한 회원</p>
        <Link href={ROUTES.adminUsers} className="text-xs text-[#555] underline">
          닫기
        </Link>
      </div>
      {error && (
        <p role="alert" className="px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {!error && !member && <p className="px-4 py-3 text-sm text-[#777]">불러오는 중...</p>}
      {member && (
        <MemberRow
          member={member}
          onChange={(next) => {
            setMember(next);
            onChange(next);
          }}
        />
      )}
    </div>
  );
}
