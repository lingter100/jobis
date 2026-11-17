"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ROUTES } from "@/constants/routes";
import { adminErrorMessage } from "@/features/admin/api";
import {
  AI_TASK_LABEL,
  adminMembershipApi,
  type AiUsageFilter,
  type AiUsageItem,
} from "@/features/admin/membership-api";
import type { AiTaskType } from "@/features/membership/api";
import { formatDateKey } from "@/lib/date";

const TASKS = Object.keys(AI_TASK_LABEL) as AiTaskType[];

/** 한국 날짜(YYYY-MM-DD). 기본 조회 기간은 오늘을 포함한 최근 7일이다. */
function koreaDate(date: Date) {
  return date.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
}

function defaultFilter(): AiUsageFilter {
  const today = new Date();
  const weekAgo = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);
  return { from: koreaDate(weekAgo), to: koreaDate(today), query: "", taskType: null };
}

/**
 * SC-33 AI 이용 현황 (WF-ADM-12). 회원별·날짜별·작업별 AI 초안·첨삭 사용량을 보여 준다. 요청 본문은 저장하지 않으며 이메일은 가린
 * 값만 보인다. 조회는 회원 목록과 같이 개인정보 조회 기록에 남는다. 등급별 한도 값은 서버 설정이며 등급 부여·회수는 회원 상세에서 한다.
 */
export function AdminAiUsageViewer() {
  const [draft, setDraft] = useState<AiUsageFilter>(defaultFilter);
  const [filter, setFilter] = useState<AiUsageFilter>(defaultFilter);
  const [items, setItems] = useState<AiUsageItem[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    adminMembershipApi.aiUsage(filter, 0).then(
      (result) => {
        if (!active) return;
        setItems(result.items);
        setPage(0);
        setHasNext(result.hasNext);
        setLoaded(true);
        setError("");
      },
      (caught: unknown) => {
        if (!active) return;
        setItems([]);
        setHasNext(false);
        setError(adminErrorMessage(caught));
      },
    );
    return () => {
      active = false;
    };
  }, [filter]);

  const loadMore = async () => {
    try {
      const result = await adminMembershipApi.aiUsage(filter, page + 1);
      setItems((current) => [...current, ...result.items]);
      setPage(page + 1);
      setHasNext(result.hasNext);
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draft.from > draft.to) {
      setError("시작일이 종료일보다 늦어요. 날짜를 다시 골라 주세요.");
      return;
    }
    setFilter({ ...draft });
  };

  const total = items.reduce((sum, item) => sum + item.requestCount, 0);

  return (
    <section className="px-6 py-8">
      <h1 className="text-[15px] font-semibold text-navy">AI 이용 현황</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        회원별·날짜별 AI 초안·첨삭 사용 횟수예요(한국 시간 기준, 결과를 받았거나 모델 응답 후 실패한
        요청). 요청 내용은 저장하지 않아요. 조회 기간은 최대 31일이고, 조회는 개인정보 조회 기록에
        남아요.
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
          <span className="block">회원</span>
          <Input
            value={draft.query}
            placeholder="닉네임·이메일"
            onChange={(event) => setDraft({ ...draft, query: event.target.value })}
            className="h-9 w-48"
          />
        </label>
        <label className="space-y-1 text-sm text-[#1c1d22]">
          <span className="block">작업</span>
          <NativeSelect
            value={draft.taskType ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, taskType: (event.target.value || null) as AiTaskType | null })
            }
          >
            <NativeSelectOption value="">전체</NativeSelectOption>
            {TASKS.map((task) => (
              <NativeSelectOption key={task} value={task}>
                {AI_TASK_LABEL[task]}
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
        {!error && !loaded && (
          <p className="px-4 py-10 text-center text-sm text-[#5c5e68]">불러오는 중…</p>
        )}
        {!error && loaded && items.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-[#5c5e68]">
            해당 기간의 사용 기록이 없어요.
          </p>
        )}
        {items.length > 0 && (
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-[#ececea] bg-[#f6f6f4] text-xs text-[#5c5e68]">
              <tr>
                <th className="px-4 py-2 font-medium">날짜</th>
                <th className="px-4 py-2 font-medium">회원</th>
                <th className="px-4 py-2 font-medium">작업</th>
                <th className="px-4 py-2 text-right font-medium">횟수</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={`${item.usageDate}-${item.memberId}-${item.taskType}`}
                  className="border-b border-[#f0f0ee] last:border-b-0"
                >
                  <td className="px-4 py-2 whitespace-nowrap text-[#1c1d22]">
                    {formatDateKey(item.usageDate)}
                  </td>
                  <td className="px-4 py-2 text-[#1c1d22]">
                    <Link
                      href={ROUTES.adminUserView(item.memberId)}
                      className="text-primary underline underline-offset-2"
                    >
                      {item.nickname}
                    </Link>
                    <span className="ml-2 text-xs text-[#8a8c95]">{item.maskedEmail}</span>
                  </td>
                  <td className="px-4 py-2 text-[#1c1d22]">{AI_TASK_LABEL[item.taskType]}</td>
                  <td className="px-4 py-2 text-right font-semibold text-[#1c1d22]">
                    {item.requestCount}회
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {items.length > 0 && (
          <p className="border-t border-[#ececea] px-4 py-2 text-right text-xs text-[#5c5e68]">
            보이는 {items.length}행 합계 {total}회
          </p>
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
