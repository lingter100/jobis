"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { adminErrorMessage } from "@/features/admin/api";
import {
  MemberSanctionControls,
  suspensionLabel,
} from "@/features/admin/components/MemberSanctionControls";
import { MemberStatusBadge } from "@/features/admin/components/MemberStatusControls";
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
 * SC-29 회원 관리 (WF-ADM-08, ADR-0087). 일반 회원만 검색하고 경고·정지·해제한다. 이메일은 가린 값만 보이고 전체 이메일은
 * 회원 상세에서 '보기'로만 본다. 관리자 계정은 관리자 계정 화면에서 다룬다. 예전 주소(`?memberId=`)로 들어오면 회원 상세로 보낸다.
 */
export function AdminMemberManager() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const focusId = Number(searchParams.get("memberId")) || null;

  useEffect(() => {
    if (focusId !== null) router.replace(ROUTES.adminUserView(focusId));
  }, [focusId, router]);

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
      <h1 className="text-[15px] font-semibold text-navy">회원 관리</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        정지된 회원은 바로 로그아웃되고 기간 정지는 끝나면 자동으로 해제돼요. 경고는 기록만 남아요.
        이메일은 회원 상세에서만 전체를 볼 수 있고, 이력·자소서 같은 개인 자료는 볼 수 없어요.
      </p>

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
                  : "border-[#e2e2de] bg-white text-[#5c5e68] hover:bg-[#f6f6f4]",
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

      <div className="mt-4 rounded border border-[#ececea] bg-white">
        {listError && (
          <p role="alert" className="px-4 py-3 text-sm text-[#b0452f]">
            {listError}
          </p>
        )}
        {!listError && items.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-[#5c5e68]">해당하는 회원이 없어요.</p>
        )}
        <ul>
          {items.map((member) => (
            <li key={member.id} className="border-b border-[#f0f0ee] last:border-b-0">
              <MemberRow member={member} onChange={updateRow} />
            </li>
          ))}
        </ul>
        {hasNext && (
          <div className="border-t border-[#ececea] p-3 text-center">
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
  const suspension = suspensionLabel(member);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <MemberStatusBadge status={member.status} />
          <span className="font-medium text-[#1c1d22]">{member.nickname}</span>
          <span className="text-sm break-all text-[#5c5e68]">{member.email}</span>
          {member.role === "ADMIN" && (
            <span className="rounded bg-navy px-2 py-0.5 text-xs text-white">관리자</span>
          )}
          <Link
            href={ROUTES.adminUserView(member.id)}
            className="text-xs text-primary underline underline-offset-2"
          >
            상세
          </Link>
        </p>
        <p className="mt-1 text-xs text-[#8a8c95]">
          회원 #{member.id} · 가입 {formatDateTime(member.createdAt)}
          {suspension && ` · ${suspension}`}
        </p>
        {member.suspendReason && (
          <p className="mt-1 text-xs text-[#b0452f]">정지 사유: {member.suspendReason}</p>
        )}
      </div>
      {member.role === "ADMIN" ? (
        <Link href={ROUTES.adminAccounts} className="text-sm text-primary underline">
          관리자 계정 화면에서 관리
        </Link>
      ) : (
        <MemberSanctionControls member={member} onChange={onChange} />
      )}
    </div>
  );
}
