"use client";

import { PageHead } from "@/components/layout/PageHead";
import { useState } from "react";
import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { cn } from "@/lib/utils";
import { STATUS_GROUPS, useApplicationStatus } from "@/features/application-status/status";
import type { ApplicationRow, RingKind, StatusGroup } from "@/features/application-status/status";

/** 시안의 상태 표시 원: 확인 필요(주황 점), 진행 중(도는 고리), 끝남(초록), 시작 전(빈 고리) */
export function Ring({ kind, className }: { kind: RingKind; className?: string }) {
  return (
    <i
      aria-hidden
      className={cn(
        "block size-3.5 shrink-0 rounded-full border-2 border-[#c4c5c9]",
        kind === "warn" && "border-[#c98318] bg-[radial-gradient(#c98318_0_3px,transparent_3.5px)]",
        kind === "run" &&
          "animate-spin border-[#0e7596] border-r-[#d5e7ed] [animation-duration:1.2s]",
        kind === "done" && "border-[#2c9d82] bg-[#2c9d82]",
        className,
      )}
    />
  );
}

/** 아직 시작하지 않은 지원은 한 번에 이어 가는 자동 지원 화면으로, 진행 중인 것은 자동 입력 화면으로 보낸다. */
const applyHref = (row: ApplicationRow) =>
  row.href ??
  (row.ring === "idle"
    ? `${ROUTES.applyRun}/?jobId=${encodeURIComponent(row.postingId)}${row.positionId ? `&positionId=${encodeURIComponent(row.positionId)}` : ""}`
    : undefined) ??
  `${ROUTES.autoApply}/?jobId=${encodeURIComponent(row.postingId)}${row.positionId ? `&positionId=${encodeURIComponent(row.positionId)}` : ""}`;
const actionLabel = (row: ApplicationRow) =>
  row.ring === "warn"
    ? "확인하러 가기"
    : row.ring === "run"
      ? "진행 보기"
      : row.ring === "done"
        ? row.group === "지원 완료"
          ? "지원 내용 보기"
          : "입력 내용 확인"
        : "자동 지원 시작";
const deadline = (row: ApplicationRow) =>
  !row.dday
    ? "마감일 확인 중"
    : row.dday === "상시"
      ? "상시 채용"
      : row.dday === "마감"
        ? "마감됨"
        : row.dday === "D-day"
          ? "오늘 마감"
          : `마감까지 ${row.dday.replace("D-", "")}일`;

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-[420px] place-items-center px-5 text-center text-[#6a6c76]">
      {children}
    </div>
  );
}

function useRows() {
  const state = useApplicationStatus();
  const notice =
    state.status === "guest" ? (
      <Notice>
        <div>
          <p>로그인하면 관심 공고와 진행 중인 지원을 볼 수 있습니다.</p>
          <Link
            href={ROUTES.auth}
            className="mt-3 inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-3.5 font-semibold text-white"
          >
            로그인
          </Link>
        </div>
      </Notice>
    ) : state.status === "loading" ? (
      <Notice>
        <p role="status">지원 목록을 불러오고 있습니다.</p>
      </Notice>
    ) : state.status === "error" ? (
      <Notice>
        <p role="alert">{state.message}</p>
      </Notice>
    ) : null;
  return { rows: state.status === "ready" ? state.rows : [], notice };
}

/** 오늘 할 일: 지원을 상태별로 묶어 메일함처럼 보여 준다 (시안 5번·14번). */
export function TodayBoard() {
  const { rows, notice } = useRows();
  const [picked, setPicked] = useState("");
  const selected = rows.find((row) => row.key === picked) ?? rows[0];

  return (
    <div
      className={cn(
        "grid min-h-0 flex-1 grid-cols-1",
        selected && "lg:grid-cols-[minmax(0,1fr)_340px]",
      )}
    >
      <section className={cn("min-w-0 border-[#ececea] pb-4", selected && "lg:border-r")}>
        <PageHead title="오늘 할 일">
          <Link href={ROUTES.jobs} className="text-[13px] text-[#5c5e68] hover:text-[#1c1d22]">
            공고 담기
          </Link>
        </PageHead>
        {notice ??
          (rows.length === 0 ? (
            <Notice>
              <div>
                <p>아직 관심 공고가 없습니다.</p>
                <Link
                  href={ROUTES.jobs}
                  className="mt-3 inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-3.5 font-semibold text-white"
                >
                  공고 담으러 가기
                </Link>
              </div>
            </Notice>
          ) : (
            STATUS_GROUPS.map((group) => {
              const items = rows.filter((row) => row.group === group);
              if (!items.length) return null;
              return (
                <div key={group}>
                  <h2 className="px-5 pt-4 pb-[5px] text-[12.5px] font-semibold text-[#5c5e68]">
                    {group}
                    <span className="ml-[7px] font-normal">{items.length}</span>
                  </h2>
                  {items.map((row) => (
                    <button
                      type="button"
                      key={row.key}
                      onClick={() => setPicked(row.key)}
                      aria-pressed={row.key === selected?.key}
                      className={cn(
                        "grid h-10 w-full grid-cols-[18px_minmax(88px,1fr)_minmax(0,1.4fr)_minmax(0,1.6fr)_52px] items-center gap-2 px-5 text-left hover:bg-[#f8f8f6]",
                        row.key === selected?.key && "bg-[#f1f1ee] hover:bg-[#f1f1ee]",
                      )}
                    >
                      <Ring kind={row.ring} />
                      <b className="truncate font-semibold">{row.company}</b>
                      <span className="truncate text-[#5c5e68]">{row.job}</span>
                      <span className="truncate text-[#5c5e68]">{row.message}</span>
                      <span className="text-right text-[#5c5e68] tabular-nums">{row.dday}</span>
                    </button>
                  ))}
                </div>
              );
            })
          ))}
      </section>
      {selected && (
        <aside className="flex min-h-0 flex-col p-[22px] lg:sticky lg:top-0 lg:h-dvh lg:self-start lg:overflow-auto">
          <h2 className="text-[19px] leading-[1.3] font-[650] tracking-[-0.01em]">
            {selected.company} {selected.job}
          </h2>
          <p className="mb-3.5 text-[#5c5e68]">{deadline(selected)}</p>
          <div className="grid min-h-[38px] grid-cols-[18px_1fr] items-center gap-2 border-t border-[#f0f0ee] py-2">
            <Ring kind={selected.ring} />
            <span className={cn(selected.ring === "warn" && "font-semibold")}>
              {selected.message}
            </span>
          </div>
          <p className="border-t border-[#f0f0ee] py-2.5 text-[13px] leading-[1.6] text-[#5c5e68]">
            {selected.detail}
          </p>
          <Link
            href={applyHref(selected)}
            className="mt-2 inline-flex h-9 w-full items-center justify-center rounded-md bg-[#1c1d22] font-semibold text-white hover:bg-[#33353d]"
          >
            {actionLabel(selected)}
          </Link>
          <Link
            href={ROUTES.jobView(selected.postingId)}
            className="mt-2 inline-flex h-9 w-full items-center justify-center rounded-md font-medium text-[#3c3e47] hover:bg-[#f6f6f4]"
          >
            공고 보기
          </Link>
        </aside>
      )}
    </div>
  );
}

const STAGE: Record<StatusGroup, string> = {
  "내 확인 필요": "확인 필요",
  "Jobis가 입력 중": "입력 중",
  "제출만 남음": "입력 확인함",
  "담아 둠": "담음",
  "지원 완료": "지원 완료",
};
const SUBMITTED: StatusGroup = "지원 완료";
const TABS = [
  { label: "전체", match: () => true },
  { label: "확인 필요", match: (row: ApplicationRow) => row.ring === "warn" },
  {
    label: "진행 중",
    match: (row: ApplicationRow) =>
      row.group !== SUBMITTED && (row.ring === "run" || row.ring === "done"),
  },
  { label: "담음", match: (row: ApplicationRow) => row.ring === "idle" },
  { label: "지원 완료", match: (row: ApplicationRow) => row.group === SUBMITTED },
];

/** 지원 현황: 담은 공고부터 입력 확인까지 모든 지원을 표 하나로 모은다 (시안 11번). */
export function StatusTable() {
  const { rows, notice } = useRows();
  const [tab, setTab] = useState("전체");
  const shown = rows.filter(TABS.find((item) => item.label === tab)?.match ?? (() => true));
  const columns =
    "grid grid-cols-[20px_minmax(0,1fr)_minmax(0,1.1fr)_110px_64px_minmax(0,1.2fr)_84px] items-center gap-2.5";

  return (
    <section className="min-w-0 flex-1 pb-4">
      <PageHead title="지원 현황">
        <div className="inline-flex gap-0.5" role="tablist" aria-label="단계">
          {TABS.map((item) => (
            <button
              type="button"
              role="tab"
              key={item.label}
              aria-selected={tab === item.label}
              onClick={() => setTab(item.label)}
              className={cn(
                "rounded-[5px] px-2.5 py-1 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f4f4f2]",
                tab === item.label &&
                  "bg-[#ececea] font-semibold text-[#1c1d22] hover:bg-[#ececea]",
              )}
            >
              {item.label} {rows.filter(item.match).length}
            </button>
          ))}
        </div>
      </PageHead>
      {notice ?? (
        <div className="px-5">
          <div
            className={cn(
              columns,
              "h-[34px] border-b border-[#ececea] text-[12.5px] font-medium text-[#5c5e68]",
            )}
          >
            <span />
            <span>회사</span>
            <span>직무</span>
            <span>단계</span>
            <span>마감</span>
            <span>상태</span>
            <span />
          </div>
          {shown.map((row) => (
            <div key={row.key} className={cn(columns, "min-h-[42px] border-b border-[#f3f3f1]")}>
              <Ring kind={row.ring} />
              <b className="truncate font-semibold">{row.company}</b>
              <span className="truncate">{row.job}</span>
              <span>{STAGE[row.group]}</span>
              <span className="tabular-nums">{row.dday}</span>
              <span className="truncate text-[#5c5e68]">{row.message}</span>
              <Link
                href={applyHref(row)}
                className="font-semibold underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
              >
                {row.ring === "warn" ? "확인" : row.ring === "idle" ? "시작" : "보기"}
              </Link>
            </div>
          ))}
          {shown.length === 0 && <Notice>이 단계의 지원이 없습니다.</Notice>}
        </div>
      )}
    </section>
  );
}

// 다른 화면이 쓰던 경로를 유지한다. 새 코드는 @/components/layout/PageHead에서 가져온다.
export { PageHead };
