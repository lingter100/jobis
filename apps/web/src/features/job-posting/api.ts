"use client";

import { useEffect, useState } from "react";

import type { JobPosting } from "@/features/job-posting/types";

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
    throw new Error(body?.detail ?? `공고 서버 응답 오류 (${response.status})`);
  }
  return response.json() as Promise<T>;
}

function errorMessage(error: unknown) {
  if (error instanceof TypeError)
    return "공고 서버에 연결하지 못했습니다. services/ai 서버가 켜져 있는지 확인하세요.";
  return error instanceof Error ? error.message : "공고를 불러오지 못했습니다.";
}

function useFetch<T>(path: string | null): FetchState<T> {
  const [state, setState] = useState<{ path: string | null; value: FetchState<T> }>({
    path,
    value: { status: "loading" },
  });

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    getJson<T>(path, controller.signal)
      .then((data) => setState({ path, value: { status: "ready", data } }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ path, value: { status: "error", message: errorMessage(error) } });
      });
    return () => controller.abort();
  }, [path]);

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
  );
}
