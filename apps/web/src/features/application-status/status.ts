"use client";

import { useEffect, useMemo, useState } from "react";

import { useAuth } from "@/features/auth/components/AuthProvider";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import { useJobPostings } from "@/features/job-posting/api";
import { personalErrorMessage, personalRequest } from "@/features/personal-api";
import { formatDday } from "@/lib/date";
import { DEMO, DEMO_ROWS } from "@/features/application-status/demo";
import { progressReview, type ProgressJob } from "@/features/application-status/progress";

/** 자동 입력 작업 목록에서 이 화면이 쓰는 값만 읽는다 (InputJobPanel의 Job과 같은 응답). */
type InputJob = {
  id: string;
  postingId: string;
  positionId: string;
  state: string;
  expiresAt: string;
  errorCode?: ProgressJob["errorCode"];
  result?: ProgressJob["result"];
};

export type RingKind = "warn" | "run" | "done" | "idle";
export type StatusGroup = "내 확인 필요" | "Jobis가 입력 중" | "제출만 남음" | "담아 둠";

export type ApplicationRow = {
  key: string;
  postingId: string;
  positionId: string;
  company: string;
  job: string;
  ring: RingKind;
  group: StatusGroup;
  /** 목록에 보이는 짧은 상태 */
  message: string;
  /** 오른쪽 상세에 보이는 설명 */
  detail: string;
  /** "D-2", "상시" 등. 마감일을 모르면 빈 문자열 */
  dday: string;
  /** 이 지원의 다음 화면. 없으면 자동 입력 화면으로 간다. */
  href?: string;
};

const STATES: Record<
  string,
  { ring: RingKind; group: StatusGroup; message: string; detail: string }
> = {
  awaiting_approval: {
    ring: "warn",
    group: "내 확인 필요",
    message: "문항과 자료 연결 승인",
    detail: "지원서 양식을 확인했습니다. 문항과 넣을 자료를 연결해 승인해 주세요.",
  },
  waiting_auth: {
    ring: "warn",
    group: "내 확인 필요",
    message: "채용 사이트 로그인",
    detail: "PC 앱이 연 채용 사이트 창에서 로그인해 주세요. 양식이 확인되면 자동으로 이어갑니다.",
  },
  needs_review: {
    ring: "warn",
    group: "내 확인 필요",
    message: "입력 내용 확인",
    detail:
      "작업을 멈췄습니다. 일부 입력됐을 수 있어 자동으로 반복하지 않습니다. 내용을 확인해 주세요.",
  },
  expired: {
    ring: "warn",
    group: "내 확인 필요",
    message: "기한이 끝남",
    detail: "PC 연결 또는 양식 확인 기한이 끝났습니다. 다시 확인해 주세요.",
  },
  queued: {
    ring: "run",
    group: "Jobis가 입력 중",
    message: "PC 대기 중",
    detail: "PC가 작업을 받기를 기다리고 있습니다. 앱이 켜져 있어야 합니다.",
  },
  observing: {
    ring: "run",
    group: "Jobis가 입력 중",
    message: "양식 확인 중",
    detail: "PC가 지원 페이지의 입력칸을 확인하고 있습니다.",
  },
  input_queued: {
    ring: "run",
    group: "Jobis가 입력 중",
    message: "입력 요청함",
    detail: "승인한 칸의 입력을 요청했습니다.",
  },
  applying: {
    ring: "run",
    group: "Jobis가 입력 중",
    message: "입력 중",
    detail: "PC가 승인한 글과 파일을 입력하고 확인하고 있습니다.",
  },
  input_verified: {
    ring: "done",
    group: "제출만 남음",
    message: "입력 확인함",
    detail: "선택한 칸의 입력값을 확인했습니다. 지원서 저장과 제출은 직접 해 주세요.",
  },
};

/** needs_review를 지원중 화면(progressState)과 같은 기준으로 갈라 묶음과 문구를 맞춘다. */
function stateInfo(job: InputJob): (typeof STATES)[string] | undefined {
  const review = progressReview(job);
  if (review?.kind === "submit_only")
    return {
      ring: "done",
      group: "제출만 남음",
      message: "입력 끝 · 제출만 남음",
      detail: "입력을 마쳤습니다. 채용 사이트에서 내용을 확인하고 직접 제출해 주세요.",
    };
  if (review?.kind === "remaining")
    return {
      ring: "warn",
      group: "내 확인 필요",
      message: `남은 칸 ${review.count}개`,
      detail: "필수인데 비어 있는 칸이 있습니다. 채용 사이트에서 남은 칸을 직접 채워 주세요.",
    };
  if (review?.kind === "interrupted")
    return {
      ring: "warn",
      group: "내 확인 필요",
      message: "작업 중단됨",
      detail: "작업이 중간에 멈췄습니다. 입력된 내용을 확인한 뒤 다시 시작해 주세요.",
    };
  return STATES[job.state];
}

export const STATUS_GROUPS: StatusGroup[] = [
  "내 확인 필요",
  "Jobis가 입력 중",
  "제출만 남음",
  "담아 둠",
];

export type ApplicationStatus =
  | { status: "guest" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: ApplicationRow[] };

/**
 * 오늘 할 일·지원 현황이 함께 쓰는 지원 목록.
 * 자동 입력 작업(중앙 API)과 담은 공고를 합쳐 공고·직무마다 한 줄로 만든다.
 */
export function useApplicationStatus(): ApplicationStatus {
  const auth = useAuth();
  const favorites = useFavorites();
  const postings = useJobPostings();
  const [jobs, setJobs] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; items: InputJob[] }
  >({ status: "loading" });

  useEffect(() => {
    if (auth.status !== "authenticated") return;
    const controller = new AbortController();
    personalRequest<InputJob[]>("/automation-input/jobs", controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setJobs({ status: "ready", items });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setJobs({ status: "error", message: personalErrorMessage(error) });
      });
    return () => controller.abort();
  }, [auth.status, auth.user?.id]);

  return useMemo<ApplicationStatus>(() => {
    if (auth.status === "loading") return { status: "loading" };
    if (auth.status !== "authenticated")
      return DEMO ? { status: "ready", rows: DEMO_ROWS } : { status: "guest" };
    if (jobs.status === "error") return jobs;
    if (jobs.status === "loading") return { status: "loading" };

    const byId = new Map(
      postings.status === "ready"
        ? postings.data.items.map((posting) => [posting.id, posting])
        : [],
    );
    const now = new Date();
    const rows = new Map<string, ApplicationRow>();
    // 같은 공고·직무에 작업이 여러 번 있으면 기한이 가장 늦은(가장 최근) 것만 보여 준다.
    [...jobs.items]
      .sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt))
      .forEach((job) => {
        const info = stateInfo(job);
        const key = `${job.postingId}:${job.positionId}`;
        if (!info || rows.has(key)) return;
        const posting = byId.get(job.postingId);
        const position = posting?.positions.find((item) => item.id === job.positionId);
        rows.set(key, {
          key,
          postingId: job.postingId,
          positionId: job.positionId,
          company: posting?.companyName ?? "공고 정보를 불러오는 중",
          job: position?.name ?? posting?.title ?? "",
          ...info,
          dday: posting ? (posting.isRolling ? "상시" : formatDday(posting.endAt, now)) : "",
        });
      });
    const started = new Set([...rows.values()].map((row) => row.postingId));
    favorites.items
      .filter((item) => item.availability === "AVAILABLE" && !started.has(item.postingId))
      .forEach((item) => {
        rows.set(`${item.postingId}:`, {
          key: `${item.postingId}:`,
          postingId: item.postingId,
          positionId: "",
          company: item.companyName,
          job: item.title,
          ring: "idle",
          group: "담아 둠",
          message: "자동 입력 전",
          detail: "담아 둔 공고입니다. 자동 입력을 시작하면 지원서의 문항부터 찾습니다.",
          dday: item.deadlineAt ? formatDday(item.deadlineAt, now) : "상시",
        });
      });
    return { status: "ready", rows: [...rows.values()] };
  }, [auth.status, jobs, postings, favorites.items]);
}
