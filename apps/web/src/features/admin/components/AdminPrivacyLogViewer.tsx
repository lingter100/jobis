"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ROUTES } from "@/constants/routes";
import { adminErrorMessage } from "@/features/admin/api";
import {
  MEMBER_STATUS_LABEL,
  adminAccountApi,
  type AdminAccount,
  type MemberStatus,
} from "@/features/admin/member-api";
import { AI_TASK_LABEL } from "@/features/admin/membership-api";
import {
  PRIVACY_ACCESS_ACTION_LABEL,
  privacyLogApi,
  type PrivacyAccessAction,
  type PrivacyAccessLog,
  type PrivacyAccessLogFilter,
} from "@/features/admin/privacy-log-api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import type { AiTaskType } from "@/features/membership/api";
import { formatDateKey, formatDateTime } from "@/lib/date";

const ACTIONS = Object.keys(PRIVACY_ACCESS_ACTION_LABEL) as PrivacyAccessAction[];

/** 한국 날짜(YYYY-MM-DD). 기본 점검 기간은 지난 1개월이다. */
function koreaDate(date: Date) {
  return date.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
}

function defaultFilter(): PrivacyAccessLogFilter {
  const today = new Date();
  const monthAgo = new Date(today);
  monthAgo.setMonth(monthAgo.getMonth() - 1);
  return { from: koreaDate(monthAgo), to: koreaDate(today), adminId: null, action: null };
}

/** 목록 조회의 조회 조건을 한 줄로 보여 준다. 기록에는 이메일 원문·문의 본문이 없다. */
function describeDetail(log: PrivacyAccessLog): string | null {
  if (!log.detail) return null;
  try {
    const detail = JSON.parse(log.detail) as {
      screen?: string;
      from?: string;
      to?: string;
      taskType?: string;
      query?: string;
      status?: string;
      page?: number;
      memberIds?: number[];
      memberId?: number;
    };
    const parts: string[] = [];
    // AI 이용 현황(SC-33)도 회원 목록 조회로 남기고 screen으로 구분한다.
    if (detail.screen === "AI_USAGE") parts.push("AI 이용 현황");
    if (detail.from && detail.to)
      parts.push(`${formatDateKey(detail.from)} ~ ${formatDateKey(detail.to)}`);
    // 기록에는 내부 값(ACTIVE, DRAFT 등)이 남으므로 화면에 쓰는 이름으로 바꿔 보여 준다.
    if (detail.taskType)
      parts.push(`작업 ${AI_TASK_LABEL[detail.taskType as AiTaskType] ?? detail.taskType}`);
    if (detail.query) parts.push(`검색어 "${detail.query}"`);
    if (detail.status)
      parts.push(`상태 ${MEMBER_STATUS_LABEL[detail.status as MemberStatus] ?? detail.status}`);
    if (detail.page !== undefined) parts.push(`${detail.page + 1}쪽`);
    if (detail.memberIds) parts.push(`회원 ${detail.memberIds.length}명`);
    if (detail.memberId !== undefined) parts.push(`문의한 회원 #${detail.memberId}`);
    return parts.join(" · ") || null;
  } catch {
    return null;
  }
}

/**
 * SC-29 개인정보 조회 기록 점검 (「개인정보의 안전성 확보조치 기준」 제8조, ADR-0088). 최고 관리자만 쓴다. 회원 목록·상세 조회,
 * 전체 이메일 보기, 문의 상세 열람이 기록되고 2년 보관 후 삭제된다. 기록을 고치거나 지울 수 없다.
 */
export function AdminPrivacyLogViewer() {
  const { user } = useAuth();
  if (user?.adminLevel !== "SUPER") {
    return (
      <section className="flex flex-col items-center px-6 py-20 text-center">
        <ShieldAlert aria-hidden className="size-10 text-mint" />
        <h1 className="mt-4 text-[15px] font-semibold text-navy">최고 관리자만 쓸 수 있어요</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          개인정보 조회 기록 점검은 최고 관리자에게 요청해 주세요.
        </p>
      </section>
    );
  }
  return <LogList />;
}

function LogList() {
  const [draft, setDraft] = useState<PrivacyAccessLogFilter>(defaultFilter);
  const [filter, setFilter] = useState<PrivacyAccessLogFilter>(defaultFilter);
  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [items, setItems] = useState<PrivacyAccessLog[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    adminAccountApi.list().then(setAdmins, () => setAdmins([]));
  }, []);

  useEffect(() => {
    let active = true;
    privacyLogApi.list(filter, 0).then(
      (result) => {
        if (!active) return;
        setItems(result.items);
        setPage(0);
        setHasNext(result.hasNext);
        setError("");
      },
      (caught: unknown) => active && setError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [filter]);

  const loadMore = async () => {
    try {
      const result = await privacyLogApi.list(filter, page + 1);
      setItems((current) => [...current, ...result.items]);
      setPage(page + 1);
      setHasNext(result.hasNext);
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFilter({ ...draft });
  };

  return (
    <section className="px-6 py-8">
      <h1 className="text-[15px] font-semibold text-navy">개인정보 조회 기록</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        회원 목록·상세 조회, 전체 이메일 보기, 문의 상세 열람이 기록돼요. 월 1회 이상 점검하세요.
        기록은 2년 보관 후 삭제되고, 고치거나 지울 수 없어요.
      </p>

      <form
        onSubmit={submit}
        className="mt-6 flex flex-wrap items-end gap-3 rounded border border-[#ececea] bg-white p-4"
      >
        <label className="space-y-1 text-sm text-[#1c1d22]">
          <span className="block">시작일</span>
          <Input
            type="date"
            value={draft.from}
            onChange={(event) => setDraft({ ...draft, from: event.target.value })}
            className="h-9 w-40"
          />
        </label>
        <label className="space-y-1 text-sm text-[#1c1d22]">
          <span className="block">종료일</span>
          <Input
            type="date"
            value={draft.to}
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
            className="h-9 w-40"
          />
        </label>
        <label className="space-y-1 text-sm text-[#1c1d22]">
          <span className="block">관리자</span>
          <NativeSelect
            value={draft.adminId === null ? "" : String(draft.adminId)}
            onChange={(event) =>
              setDraft({
                ...draft,
                adminId: event.target.value ? Number(event.target.value) : null,
              })
            }
          >
            <NativeSelectOption value="">전체</NativeSelectOption>
            {admins.map((account) => (
              <NativeSelectOption key={account.id} value={String(account.id)}>
                {account.nickname}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="space-y-1 text-sm text-[#1c1d22]">
          <span className="block">업무</span>
          <NativeSelect
            value={draft.action ?? ""}
            onChange={(event) =>
              setDraft({
                ...draft,
                action: (event.target.value || null) as PrivacyAccessAction | null,
              })
            }
          >
            <NativeSelectOption value="">전체</NativeSelectOption>
            {ACTIONS.map((action) => (
              <NativeSelectOption key={action} value={action}>
                {PRIVACY_ACCESS_ACTION_LABEL[action]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit">조회</Button>
      </form>

      <div className="mt-4 overflow-x-auto rounded border border-[#ececea] bg-white">
        {error && (
          <p role="alert" className="px-4 py-3 text-sm text-[#b0452f]">
            {error}
          </p>
        )}
        {!error && items.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-[#5c5e68]">
            해당 기간의 기록이 없어요.
          </p>
        )}
        {items.length > 0 && (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-[#ececea] bg-[#f6f6f4] text-xs text-[#5c5e68]">
              <tr>
                <th className="px-4 py-2 font-medium">일시</th>
                <th className="px-4 py-2 font-medium">관리자</th>
                <th className="px-4 py-2 font-medium">업무</th>
                <th className="px-4 py-2 font-medium">대상·조건</th>
                <th className="px-4 py-2 font-medium">IP</th>
              </tr>
            </thead>
            <tbody>
              {items.map((log) => (
                <tr key={log.id} className="border-b border-[#f0f0ee] last:border-b-0">
                  <td className="px-4 py-2 whitespace-nowrap text-[#1c1d22]">
                    {formatDateTime(log.createdAt)}
                  </td>
                  <td className="px-4 py-2 text-[#1c1d22]">
                    {log.adminNickname ?? `관리자 #${log.adminId}`}
                  </td>
                  <td className="px-4 py-2 text-[#1c1d22]">
                    {PRIVACY_ACCESS_ACTION_LABEL[log.action]}
                  </td>
                  <td className="px-4 py-2 text-[#5c5e68]">
                    {log.targetType === "MEMBER" && log.targetId !== null && (
                      <Link
                        href={ROUTES.adminUserView(log.targetId)}
                        className="text-primary underline underline-offset-2"
                      >
                        회원 #{log.targetId}
                      </Link>
                    )}
                    {log.targetType === "INQUIRY" && <span>문의 #{log.targetId}</span>}
                    {describeDetail(log) && (
                      <span className="ml-2 text-xs text-[#8a8c95]">{describeDetail(log)}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-[#5c5e68]">
                    {log.clientIp ?? "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {hasNext && (
          <div className="border-t border-[#ececea] p-3 text-center">
            <Button variant="outline" size="sm" onClick={() => void loadMore()}>
              더 보기
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
