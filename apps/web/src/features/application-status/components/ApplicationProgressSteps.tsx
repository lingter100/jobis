"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { ROUTES } from "@/constants/routes";
import { cn } from "@/lib/utils";
import {
  canRetryObservation,
  progressCoverage,
  progressState,
  progressSummary,
  type ProgressJob,
} from "../progress";
import type { RingKind } from "../status";
import { Ring } from "./ApplicationBoard";

const action =
  "mt-3 inline-flex min-h-9 items-center rounded-md border border-[#dededb] px-3 py-2 text-[13px] font-medium text-[#1c1d22] hover:bg-[#f6f6f4]";

function Step({
  number,
  title,
  label,
  ring = "idle",
  children,
}: {
  number: number;
  title: string;
  label: string;
  ring?: RingKind;
  children: ReactNode;
}) {
  return (
    <li className="border-b border-[#ececea] last:border-b-0">
      <details className="group">
        <summary className="flex min-h-[70px] cursor-pointer list-none items-center gap-3 py-4 focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4b8aaa] [&::-webkit-details-marker]:hidden">
          <Ring kind={ring} />
          <span className="text-[13px] text-[#8a8c94] tabular-nums">{number}</span>
          <span className="min-w-0 flex-1 text-[15px] font-medium text-[#1c1d22]">{title}</span>
          <span
            className={cn(
              "shrink-0 text-[12px] text-[#73757e]",
              ring === "warn" && "text-[#a36d23]",
            )}
          >
            {label}
          </span>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="size-4 shrink-0 text-[#8a8c94] transition-transform group-open:rotate-180"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="m5 7.5 5 5 5-5" />
          </svg>
        </summary>
        <div className="pb-5 pl-0 text-[13px] leading-relaxed text-[#5c5e68] sm:pl-12">
          {children}
        </div>
      </details>
    </li>
  );
}

/** 큰 단계는 탐색 구획이다. 중앙 작업이 제공하지 않는 초안·문항 확정 상태를 추정하지 않는다. */
export function ApplicationProgressSteps({ job }: { job: ProgressJob }) {
  const summary = progressSummary(job);
  const coverage = progressCoverage(job);
  const state = progressState(job);
  const beforeInput =
    canRetryObservation(job) ||
    ["queued", "observing", "waiting_auth", "awaiting_approval"].includes(job.state);
  const observed = !!job.observationId;
  const received =
    observed ||
    [
      "observing",
      "waiting_auth",
      "awaiting_approval",
      "input_queued",
      "applying",
      "input_verified",
    ].includes(job.state);
  const reviewHref = `${ROUTES.autoApply}/?jobId=${encodeURIComponent(job.postingId)}&positionId=${encodeURIComponent(job.positionId)}`;
  return (
    <div className="px-5 pt-2">
      <ol aria-label="자동 지원 단계">
        <Step
          number={1}
          title="PC 연결 확인"
          label={received ? "작업 수신함" : job.state === "queued" ? "PC 대기 중" : "연결 확인"}
          ring={received ? "done" : job.state === "queued" ? "run" : "idle"}
        >
          <p>
            {received
              ? "PC에서 이 지원 작업을 받은 기록이 있습니다."
              : "연결된 PC 앱이 켜져 있어야 작업을 받을 수 있습니다."}{" "}
            현재 PC 연결 상태를 확인해 주세요.
          </p>
          <Link href={ROUTES.pcConnect} className={action}>
            PC 연결 확인
          </Link>
        </Step>
        <Step
          number={2}
          title="지원서 문항 확인"
          label={
            observed
              ? "확인 기록 있음"
              : canRetryObservation(job)
                ? "확인 중단"
                : job.state === "observing"
                  ? "확인 중"
                  : job.state === "waiting_auth"
                    ? "로그인 필요"
                    : "대기"
          }
          ring={
            observed
              ? "done"
              : canRetryObservation(job)
                ? "warn"
                : job.state === "observing"
                  ? "run"
                  : job.state === "waiting_auth"
                    ? "warn"
                    : "idle"
          }
        >
          <p>
            {observed
              ? "지원 화면을 확인한 기록이 있습니다. 실제 지원서의 문항과 입력 항목을 검토해 주세요."
              : job.state === "waiting_auth"
                ? "PC 앱이 연 채용 사이트 창에서 로그인하면 문항 확인을 이어갈 수 있습니다."
                : "PC가 지원서 문항을 확인하면 여기에 확인 범위가 표시됩니다."}
          </p>
          {coverage && (
            <p className="mt-2">
              지원 화면 {coverage.pagesObserved}개 · 관찰한 입력 항목 {coverage.observedFields}개
            </p>
          )}
          <Link href={reviewHref} className={action}>
            지원 문항 보기
          </Link>
        </Step>
        <Step number={3} title="지원서에 넣을 정보" label="자료 확인">
          <p>
            저장한 이력·자기소개서·첨부파일 중 이 지원서에 넣을 자료를 확인하고, 지원 항목과 연결해
            주세요.
          </p>
          <Link href={reviewHref} className={action}>
            지원 자료 확인
          </Link>
        </Step>
        <Step number={4} title="문항 확정" label="별도 확인">
          <p>확인한 문항의 내용·글자 수 제한·선택한 직무가 맞는지 검토해 주세요.</p>
          <Link href={reviewHref} className={action}>
            문항·자료 연결 검토
          </Link>
        </Step>
        <Step number={5} title="자기소개서 초안" label="별도 확인">
          <p>지원 문항에 맞춰 자기소개서 초안을 작성하고, 자동 입력 전에 내용을 검토해 주세요.</p>
          <Link href={ROUTES.coverLetters} className={action}>
            자기소개서 확인
          </Link>
        </Step>
        <Step
          number={6}
          title="입력 승인"
          label={
            job.approvalId
              ? "승인 기록 있음"
              : job.state === "awaiting_approval"
                ? "승인 대기"
                : "승인 확인"
          }
          ring={job.approvalId ? "done" : job.state === "awaiting_approval" ? "warn" : "idle"}
        >
          <p>
            {job.approvalId
              ? "입력 승인 기록이 있습니다. 현재 승인 상태와 선택한 자료는 입력 승인 화면에서 확인해 주세요."
              : "입력할 글과 첨부자료, 대상 PC를 확인한 뒤 입력할 범위를 승인해 주세요."}
          </p>
          <Link href={reviewHref} className={action}>
            입력 승인 확인
          </Link>
        </Step>
        <Step
          number={7}
          title="지원서 자동 입력"
          label={beforeInput ? "입력 전" : state.label}
          ring={beforeInput ? "idle" : state.ring}
        >
          <p className="mb-3">{state.note}</p>
          {summary.fields.length ? (
            <ol aria-label="문항별 진행상황">
              {summary.fields.map((field, index) => (
                <li
                  key={field.key}
                  className="grid min-h-[43px] grid-cols-[18px_minmax(0,1fr)_100px] items-center gap-x-3 border-b border-[#f0f0ee] py-2 sm:grid-cols-[18px_minmax(0,1.3fr)_minmax(90px,0.8fr)_120px]"
                >
                  <Ring kind={field.ring} />
                  <span className="min-w-0 font-medium break-words">
                    {index + 1}. {field.name}
                  </span>
                  <span className="hidden text-[#73757e] sm:block">{field.kind}</span>
                  <span
                    className={cn(
                      "text-right text-[13px] text-[#5c5e68]",
                      field.ring === "warn" && "text-[#a36d23]",
                    )}
                  >
                    {field.label}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="border-t border-[#f0f0ee] py-4">
              {observed
                ? "확인한 문항의 세부 진행 기록이 아직 없습니다."
                : "문항을 확인하면 항목별 진행상황이 표시됩니다."}
            </p>
          )}
          {job.result?.latestResultAccepted === false && (
            <p className="mt-4 text-[#a36d23]">
              최신 입력 결과를 확인하지 못했습니다. 확인된 입력 기록만 표시합니다.
            </p>
          )}
          {coverage?.overflow && (
            <p className="mt-4">
              항목명은 최대 256개까지 표시하며, 위 개수는 관찰한 전체 항목 기준입니다.
            </p>
          )}
          <Link href={reviewHref} className={action}>
            입력 결과 자세히 보기
          </Link>
        </Step>
      </ol>
      <p className="mt-5 text-[12px] leading-relaxed text-[#8a8c94]">
        이 진행률은 관찰한 항목의 입력 확인 기준입니다. 지원서 저장·제출 결과는 채용 사이트에서
        확인해 주세요.
      </p>
    </div>
  );
}
