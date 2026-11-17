"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";

import { PageHead } from "@/components/layout/PageHead";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { useJobPostings } from "@/features/job-posting/api";
import { cn } from "@/lib/utils";
import { personalErrorMessage, personalRequest } from "@/features/personal-api";
import {
  progressCoverage,
  progressState,
  progressSummary,
  RUNNING_STATES,
  type ProgressJob,
} from "../progress";
import { useInputProgress } from "../use-input-progress";
import { Ring } from "./ApplicationBoard";

function Message({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-[360px] place-items-center px-5 text-center text-[#6a6c76]">
      {children}
    </div>
  );
}

export function InProgressPage() {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user)
    return (
      <section>
        <PageHead title="지원중" />
        <Message>
          {auth.status === "loading" ? (
            <p role="status">로그인 상태를 확인하고 있습니다.</p>
          ) : (
            <div>
              <p>
                {auth.status === "unavailable"
                  ? "로그인 상태를 확인하지 못했습니다."
                  : "로그인하면 진행 중인 지원을 볼 수 있습니다."}
              </p>
              <Link
                href={ROUTES.auth}
                className="mt-3 inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-4 font-semibold text-white"
              >
                로그인
              </Link>
            </div>
          )}
        </Message>
      </section>
    );
  // 계정 전환 순간 이전 기업·문항·조회 결과를 함께 폐기한다.
  return <OwnedProgress key={auth.user.id} ownerId={String(auth.user.id)} />;
}

function OwnedProgress({ ownerId }: { ownerId: string }) {
  const params = useSearchParams();
  const requestedPosting = params.get("jobId");
  const requestedPosition = params.get("positionId");
  const { jobs, checkedAt, error, refresh } = useInputProgress(ownerId);
  // 끝난 지원을 닫는다. 한 번 더 눌러 확인한 뒤에만 보낸다.
  const [closing, setClosing] = useState<{
    key: string;
    outcome: "submitted" | "withdrawn";
  } | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const closeRunning = useRef(false);
  const [closeError, setCloseError] = useState("");
  const close = async (job: ProgressJob, outcome: "submitted" | "withdrawn") => {
    if (closeRunning.current) return;
    closeRunning.current = true;
    setCloseBusy(true);
    setCloseError("");
    try {
      await personalRequest(
        `/automation-input/jobs/${encodeURIComponent(job.id)}/close`,
        new AbortController().signal,
        "POST",
        { expectedOwnerId: ownerId, outcome },
      );
      // 이 PC 앱이 그 지원서 창을 보관하고 있으면 함께 닫아 다음 작업을 받을 수 있게 한다. 실패해도 닫기는 끝난 것이다.
      await window.jobisAutomation?.closeGeneric?.(job.id).catch(() => {});
      setClosing(null);
      refresh();
    } catch (reason) {
      setCloseError(personalErrorMessage(reason));
    } finally {
      closeRunning.current = false;
      setCloseBusy(false);
    }
  };
  const postings = useJobPostings();
  const scope = JSON.stringify([requestedPosting, requestedPosition]);
  const [picked, setPicked] = useState({ scope: "", key: "" });
  const selectionKey = (job: ProgressJob) => JSON.stringify([job.postingId, job.positionId]);
  const selected =
    jobs.find((job) => picked.scope === scope && selectionKey(job) === picked.key) ??
    jobs.find(
      (job) =>
        job.postingId === requestedPosting &&
        (!requestedPosition || job.positionId === requestedPosition),
    ) ??
    jobs[0];
  const describe = (job: ProgressJob) => {
    const posting =
      postings.status === "ready"
        ? postings.data.items.find((p) => p.id === job.postingId)
        : undefined;
    return {
      company:
        posting?.companyName ??
        (postings.status === "loading" ? "기업 정보 확인 중" : "기업 정보 확인 불가"),
      title:
        posting?.positions.find((p) => p.id === job.positionId)?.name ??
        posting?.title ??
        `지원 작업 ${jobs.indexOf(job) + 1}`,
    };
  };
  const info = selected ? describe(selected) : null;
  const summary = selected ? progressSummary(selected) : null;
  const state = selected ? progressState(selected) : null;

  return (
    <div
      className={cn(
        "grid min-h-0 flex-1 grid-cols-1",
        selected && "lg:grid-cols-[minmax(0,1fr)_340px]",
      )}
    >
      <section className={cn("min-w-0 pb-6", selected && "border-[#ececea] lg:border-r")}>
        <PageHead title="지원중">
          <span className="text-[13px] text-[#6a6c76]">
            {checkedAt !== null ? `${jobs.length}개 지원` : error ? "연결 확인 필요" : "조회 중"}
          </span>
        </PageHead>
        {error && (
          <p
            role="alert"
            className="border-b border-[#ececea] bg-[#fbf7ef] px-5 py-3 text-[13px] text-[#8c621e]"
          >
            {error}{" "}
            {checkedAt !== null
              ? "아래는 마지막으로 확인한 상태입니다."
              : "다시 연결되면 상태를 불러옵니다."}
          </p>
        )}
        {postings.status === "error" && selected && (
          <p
            role="status"
            className="border-b border-[#ececea] px-5 py-3 text-[13px] text-[#73757e]"
          >
            기업·직무 정보를 불러오지 못했습니다. 진행 기록은 계속 확인할 수 있습니다.
          </p>
        )}
        {!checkedAt && !error ? (
          <Message>
            <p role="status">진행 중인 지원을 불러오고 있습니다.</p>
          </Message>
        ) : !selected ? (
          <Message>
            <div>
              <p>
                {error ? "지원 상태를 확인하지 못했습니다." : "아직 진행 중인 지원이 없습니다."}
              </p>
              {!error && (
                <>
                  <p className="mt-1 text-[13px]">
                    지원을 시작하면 기업별 진행상황이 여기에 표시됩니다.
                  </p>
                  <Link
                    href={ROUTES.today}
                    className="mt-4 inline-flex h-9 items-center rounded-md border border-[#dededb] px-4 font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
                  >
                    할 일 보기
                  </Link>
                </>
              )}
            </div>
          </Message>
        ) : (
          <>
            <nav
              aria-label="진행 중인 지원 선택"
              className="flex overflow-x-auto border-b border-[#ececea] px-5"
            >
              {jobs.map((job) => {
                const label = describe(job);
                return (
                  <button
                    key={job.id}
                    type="button"
                    aria-pressed={job.id === selected.id}
                    onClick={() => setPicked({ scope, key: selectionKey(job) })}
                    className={cn(
                      "flex shrink-0 items-center gap-2.5 border-b-2 border-transparent px-4 py-3 text-left first:pl-0",
                      job.id === selected.id
                        ? "border-[#4b8aaa] text-[#1c1d22]"
                        : "text-[#73757e] hover:text-[#1c1d22]",
                    )}
                  >
                    <Ring kind={progressState(job).ring} />
                    <span>
                      <span className="block font-semibold">{label.company}</span>
                      <span className="block max-w-[220px] truncate text-[12px] font-normal text-[#73757e]">
                        {label.title}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>
            <div className="flex min-h-[52px] items-center justify-between gap-3 px-5 py-3">
              <h2 className="min-w-0 font-semibold">
                {info?.company} {info?.title} 지원서
              </h2>
              <span
                aria-label="입력 확인 수"
                className="shrink-0 text-[13px] text-[#73757e] tabular-nums"
              >
                {summary?.total ? (
                  <>
                    <b className="font-semibold text-[#4b8aaa]">{summary.confirmed}</b> /{" "}
                    {summary.total}
                  </>
                ) : (
                  state?.label
                )}
              </span>
            </div>
            {summary?.total ? (
              <div
                role="progressbar"
                aria-label="관찰한 항목 입력 확인"
                aria-valuemin={0}
                aria-valuemax={summary.total}
                aria-valuenow={summary.confirmed}
                className="h-[3px] bg-[#ececea]"
              >
                <div
                  className="h-full bg-[#4b8aaa] transition-[width] duration-300"
                  style={{ width: `${Math.min(100, (summary.confirmed / summary.total) * 100)}%` }}
                />
              </div>
            ) : (
              <div className="h-[3px] bg-[#ececea]" />
            )}
            <div className="px-5 pt-4">
              <div className="mb-2 flex items-center justify-between gap-3 text-[12.5px] text-[#73757e]">
                <p>문항과 입력 항목 {summary?.total ?? (summary?.fields.length || "")}</p>
                <span className={cn(state?.ring === "warn" && "text-[#a36d23]")}>
                  {state?.label}
                </span>
              </div>
              {summary?.fields.length ? (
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
                <p className="border-t border-[#f0f0ee] py-7 text-[13px] text-[#73757e]">
                  {selected.observationId
                    ? "확인한 문항의 세부 진행 기록이 아직 없습니다."
                    : "문항을 확인하면 항목별 진행상황이 표시됩니다."}
                </p>
              )}
              {selected.result?.latestResultAccepted === false && (
                <p className="mt-4 text-[13px] text-[#a36d23]">
                  최신 입력 결과를 확인하지 못했습니다. 확인된 입력 기록만 표시합니다.
                </p>
              )}
              {progressCoverage(selected)?.overflow && (
                <p className="mt-4 text-[13px] text-[#73757e]">
                  항목명은 최대 256개까지 표시하며, 위 개수는 관찰한 전체 항목 기준입니다.
                </p>
              )}
              <p className="mt-5 text-[12px] leading-relaxed text-[#8a8c94]">
                이 진행률은 관찰한 항목의 입력 확인 기준입니다. 지원서 저장·제출 결과는 채용
                사이트에서 확인해 주세요.
              </p>
            </div>
          </>
        )}
      </section>
      {selected && (
        <aside
          aria-label="진행 기록"
          className="border-t border-[#ececea] p-[22px] lg:sticky lg:top-0 lg:h-dvh lg:self-start lg:overflow-y-auto lg:border-t-0"
        >
          <h2 className="text-[17px] font-semibold">진행 기록</h2>
          <p className="mt-0.5 text-[13px] text-[#8a8c94]">
            {info?.company} · {info?.title}
          </p>
          <div className="mt-6 flex items-start gap-2.5">
            <span className="pt-1">
              <Ring kind={state!.ring} />
            </span>
            <div>
              <p className="font-semibold">{state?.label}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-[#73757e]">{state?.note}</p>
            </div>
          </div>
          <ol className="mt-5 space-y-3 text-[13px] text-[#73757e]">
            {!!summary?.confirmed && <li>관찰한 항목 중 {summary.confirmed}개 입력 확인</li>}
            {progressCoverage(selected) && (
              <li>
                지원 화면 {progressCoverage(selected)!.pagesObserved}개 · 입력 항목{" "}
                {summary?.total ?? 0}개 확인
              </li>
            )}
            {[...(selected.rounds ?? [])].reverse().map((round) => (
              <li key={round.sequence}>
                {round.sequence}차 작업 · {progressState({ ...selected, state: round.state }).label}
              </li>
            ))}
          </ol>
          <Link
            href={`${ROUTES.autoApply}/?jobId=${encodeURIComponent(selected.postingId)}&positionId=${encodeURIComponent(selected.positionId)}`}
            className="mt-7 flex min-h-9 items-center justify-center rounded-md border border-[#dededb] px-3 py-2 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f6f6f4]"
          >
            입력 내용 확인
          </Link>
          {RUNNING_STATES.has(selected.state) ? (
            <p className="mt-3 text-[12px] leading-relaxed text-[#8a8c94]">
              작업이 끝나면 지원 완료로 표시하거나 지원을 그만둘 수 있어요.
            </p>
          ) : closing?.key === selectionKey(selected) ? (
            <div className="mt-3 rounded-md border border-[#ececea] p-3 text-[13px]">
              <p className="leading-relaxed text-[#5c5e68]">
                {closing.outcome === "submitted"
                  ? "채용 사이트에서 직접 제출하셨나요? 지원 완료로 표시하면 지원중 목록에서 빠져요."
                  : "이 지원을 그만둘까요? 지원중 목록에서 빠지고, 입력 기록은 남아 있어요."}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={closeBusy}
                  onClick={() => void close(selected, closing.outcome)}
                  className="min-h-9 flex-1 rounded-md bg-[#1c1d22] px-3 font-semibold text-white disabled:opacity-50"
                >
                  {closing.outcome === "submitted" ? "지원 완료로 표시" : "그만두기"}
                </button>
                <button
                  type="button"
                  disabled={closeBusy}
                  onClick={() => setClosing(null)}
                  className="min-h-9 rounded-md border border-[#dededb] px-3 font-medium text-[#5c5e68]"
                >
                  돌아가기
                </button>
              </div>
              {closeError && (
                <p role="alert" className="mt-2 text-[12px] text-[#b3453a]">
                  {closeError}
                </p>
              )}
            </div>
          ) : (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => (
                  setCloseError(""),
                  setClosing({ key: selectionKey(selected), outcome: "submitted" })
                )}
                className="min-h-9 flex-1 rounded-md border border-[#dededb] px-3 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f6f6f4]"
              >
                지원 완료로 표시
              </button>
              <button
                type="button"
                onClick={() => (
                  setCloseError(""),
                  setClosing({ key: selectionKey(selected), outcome: "withdrawn" })
                )}
                className="min-h-9 flex-1 rounded-md border border-[#dededb] px-3 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f6f6f4]"
              >
                지원 그만두기
              </button>
            </div>
          )}
          {checkedAt !== null && (
            <p className="mt-5 text-[12px] text-[#8a8c94]">
              마지막 상태 확인{" "}
              {new Date(checkedAt).toLocaleTimeString("ko-KR", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
              <br />
              {error ? "연결되면 최신 상태로 갱신합니다." : "진행상황을 자동으로 확인합니다."}
            </p>
          )}
        </aside>
      )}
    </div>
  );
}
