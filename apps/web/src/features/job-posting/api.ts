"use client";

import { useEffect, useState } from "react";
import { applyPostingMetadata, type PostingMetadataPatch } from "./metadata";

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

// 공개 목록만 메모리에 보관한다. 상세·개인 자료와 브라우저 저장소는 사용하지 않는다.
const LIST_PATH = "/api/v1/job-postings";
let listSnapshot: { data: unknown; checkedAt: number } | undefined;
function listSnapshotFor<T>(path: string | null): T | undefined {
  return path === LIST_PATH && listSnapshot && Date.now() - listSnapshot.checkedAt < 300000
    ? (listSnapshot.data as T)
    : undefined;
}

// 공고 전체 목록(수십 MB)을 같은 화면의 여러 부분이 동시에 요청해도 한 번만 받는다.
// 한 화면 요소가 사라져도 다른 요소가 기다리는 요청은 취소하지 않는다.
let listInFlight: Promise<unknown> | undefined;

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  if (path === LIST_PATH) {
    listInFlight ??= fetchJson(path).finally(() => {
      listInFlight = undefined;
    });
    return abortable(listInFlight as Promise<T>, signal);
  }
  return fetchJson<T>(path, signal);
}

async function fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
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
  const data = (await response.json()) as T;
  if (path === LIST_PATH) listSnapshot = { data, checkedAt: Date.now() };
  return data;
}

function errorMessage(error: unknown) {
  if (error instanceof TypeError)
    return "공고를 불러오지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.";
  return error instanceof Error ? error.message : "공고를 불러오지 못했습니다.";
}

function useFetch<T>(
  path: string | null,
  refreshWhen?: (data: T) => boolean,
  refreshLimit = CONTENT_REFRESH_LIMIT,
  refreshInterval = CONTENT_REFRESH_INTERVAL,
): FetchState<T> {
  const [state, setState] = useState<{ path: string | null; value: FetchState<T> }>({
    path,
    value:
      listSnapshotFor<T>(path) !== undefined
        ? { status: "ready", data: listSnapshotFor<T>(path) as T }
        : { status: "loading" },
  });

  useEffect(() => {
    if (!path) return;
    if (path === LIST_PATH && listSnapshot && Date.now() - listSnapshot.checkedAt < 30000) return;
    let active = true;
    let controller: AbortController | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const fetchData = (attempt: number) => {
      const requestController = new AbortController();
      controller = requestController;
      const requestTimeout = setTimeout(() => requestController.abort("timeout"), 30000);
      timeout = requestTimeout;
      getJson<T>(path, requestController.signal)
        .then((data) => {
          if (!active) return;
          setState({ path, value: { status: "ready", data } });
          if (attempt < refreshLimit && refreshWhen?.(data)) {
            refreshTimer = setTimeout(() => fetchData(attempt + 1), refreshInterval);
          }
        })
        .catch((error: unknown) => {
          if (!active) return;
          if (requestController.signal.aborted && requestController.signal.reason !== "timeout")
            return;
          // 백그라운드 재조회 실패로 이미 읽은 공고 전체를 오류 화면으로 바꾸지 않는다.
          if (attempt > 0) {
            // 준비 중인 원문은 일시 장애·타임아웃 이후에도 새 요청으로 확인한다.
            if (attempt < refreshLimit && refreshWhen) {
              refreshTimer = setTimeout(() => fetchData(attempt + 1), refreshInterval);
            }
            return;
          }
          if (listSnapshotFor<T>(path) !== undefined) return;
          setState({
            path,
            value: {
              status: "error",
              message:
                requestController.signal.reason === "timeout"
                  ? "공고 조회가 지연되고 있습니다. 잠시 후 다시 시도해 주세요."
                  : errorMessage(error),
            },
          });
        })
        .finally(() => clearTimeout(requestTimeout));
    };
    fetchData(0);
    return () => {
      active = false;
      clearTimeout(timeout);
      clearTimeout(refreshTimer);
      controller?.abort();
    };
  }, [path, refreshWhen, refreshLimit, refreshInterval]);

  // 경로가 바뀐 직후에는 이전 결과 대신 로딩으로 보여 준다
  return state.path === path ? state.value : { status: "loading" };
}

/** 채용달력 공고 목록 (중복 공고는 서버에서 한 건으로 합쳐져 온다) */
export function useJobPostings() {
  return useFetch<{ items: JobPosting[]; total: number }>("/api/v1/job-postings");
}

export function useJobPosting(postingId: string | null) {
  const state = useFetch<JobPosting>(
    postingId ? `/api/v1/job-postings/${encodeURIComponent(postingId)}` : null,
    needsContentRefresh,
  );
  const enriched = usePostingMetadata(state.status === "ready" ? [state.data] : []);
  return state.status === "ready" ? { ...state, data: enriched[0] } : state;
}

type PostingMetadata = {
  items: PostingMetadataPatch[];
  pending: boolean;
};
const metadataPending = (data: PostingMetadata) => data.pending;

/** 표시 중인 최대 24개만 보완한다. 기존 API에서 미지원이면 원래 공고를 유지한다. */
export function usePostingMetadata(postings: JobPosting[]) {
  const ids = postings
    .slice(0, 24)
    .map((posting) => posting.id)
    .join(",");
  const state = useFetch<PostingMetadata>(
    ids ? `/api/v1/job-posting-metadata?ids=${encodeURIComponent(ids)}` : null,
    metadataPending,
    // 로고 수집이 끝나기 전에 3분 제한으로 갱신을 중단하지 않는다.
    Number.POSITIVE_INFINITY,
    30000,
  );
  return applyPostingMetadata(
    postings,
    state.status === "ready" && Array.isArray(state.data.items) ? state.data.items : [],
  );
}
