"use client";

import { useEffect, useState } from "react";

import type { JobPosting } from "@/features/job-posting/types";
import {
  needsContentRefresh,
  CONTENT_REFRESH_INTERVAL,
  CONTENT_REFRESH_LIMIT,
} from "./content-refresh";

/** 공고를 내려주는 AI 서버 주소 (services/ai). 정적 export라 브라우저에서 바로 부른다. */
export const AI_API_URL = (process.env.NEXT_PUBLIC_AI_API_URL ?? "http://localhost:8000").replace(
  /\/$/,
  "",
);

export type FetchState<T> =
  { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${AI_API_URL}${path}`, { signal });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      response.status === 404
        ? "삭제되었거나 더 이상 제공되지 않는 공고입니다. 목록에서 다른 공고를 선택해 주세요."
        : typeof body?.detail === "string"
          ? body.detail
          : `공고를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요. (${response.status})`,
    );
  }
  return response.json() as Promise<T>;
}

function errorMessage(error: unknown) {
  if (error instanceof TypeError)
    return "공고를 불러오지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.";
  return error instanceof Error ? error.message : "공고를 불러오지 못했습니다.";
}

function useFetch<T>(path: string | null, refreshWhen?: (data: T) => boolean): FetchState<T> {
  const [state, setState] = useState<{ path: string | null; value: FetchState<T> }>({
    path,
    value: { status: "loading" },
  });

  useEffect(() => {
    if (!path) return;
    let active = true;
    const controller = new AbortController();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const fetchData = (attempt: number) => {
      timeout = setTimeout(() => controller.abort("timeout"), 30000);
      getJson<T>(path, controller.signal)
        .then((data) => {
          if (!active) return;
          setState({ path, value: { status: "ready", data } });
          if (attempt < CONTENT_REFRESH_LIMIT && refreshWhen?.(data)) {
            refreshTimer = setTimeout(() => fetchData(attempt + 1), CONTENT_REFRESH_INTERVAL);
          }
        })
        .catch((error: unknown) => {
          if (!active) return;
          if (controller.signal.aborted && controller.signal.reason !== "timeout") return;
          // 백그라운드 재조회 실패로 이미 읽은 공고 전체를 오류 화면으로 바꾸지 않는다.
          if (attempt > 0) return;
          setState({
            path,
            value: {
              status: "error",
              message:
                controller.signal.reason === "timeout"
                  ? "공고 조회가 지연되고 있습니다. 잠시 후 다시 시도해 주세요."
                  : errorMessage(error),
            },
          });
        })
        .finally(() => clearTimeout(timeout));
    };
    fetchData(0);
    return () => {
      active = false;
      clearTimeout(timeout);
      clearTimeout(refreshTimer);
      controller.abort();
    };
  }, [path, refreshWhen]);

  // 경로가 바뀐 직후에는 이전 결과 대신 로딩으로 보여 준다
  return state.path === path ? state.value : { status: "loading" };
}

/** 채용달력 공고 목록 (중복 공고는 서버에서 한 건으로 합쳐져 온다) */
export function useJobPostings() {
  return useFetch<{ items: JobPosting[]; total: number }>("/api/v1/job-postings");
}

export function useJobPosting(postingId: string | null) {
  return useFetch<JobPosting>(
    postingId ? `/api/v1/job-postings/${encodeURIComponent(postingId)}` : null,
    needsContentRefresh,
  );
}
