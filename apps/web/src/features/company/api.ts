"use client";

import { useEffect, useState } from "react";
import { AI_API_URL } from "@/features/job-posting/api";

export type Company = {
  id: string;
  displayName?: string;
  name: string;
  englishName: string | null;
  ceo: string | null;
  industry: string | null;
  establishedAt: string | null;
  address: string | null;
  website: string | null;
  employees: number | null;
  tenure: string | null;
  phone: string | null;
  dartCode: string | null;
  business: string | null;
  market: string | null;
  updatedAt: string | null;
  source: string;
};

type CompanyResult = {
  items: Company[];
  quickItems?: Company[];
  unavailableCount?: number;
  /** 서버에 금융위원회 인증키가 없어 이름만 내려온 목록이다. 직원 수 등은 "미제공"이 아니라 "연결 준비 중"이다. */
  detailsUnavailable?: boolean;
  total: number;
  page: number;
  pageSize: number;
  truncated: boolean;
};
type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: CompanyResult };

export function useCompanies(keyword: string | null, page: number, revision: number) {
  const request = `${keyword}:${page}:${revision}`;
  const [result, setResult] = useState<{ request: string; state: State } | null>(null);
  useEffect(() => {
    if (keyword === null) return;
    let disposed = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 25000);
    const params = new URLSearchParams({ keyword, page: String(page) });
    const path = keyword
      ? `/api/v1/companies?${params}`
      : `/api/v1/companies/discover?page=${page}`;
    fetch(`${AI_API_URL}${path}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            typeof data.detail === "string" ? data.detail : "기업정보를 불러오지 못했습니다.",
          );
        return data as CompanyResult;
      })
      .then((data) => {
        if (!disposed) setResult({ request, state: { status: "ready", data } });
      })
      .catch((error: unknown) => {
        if (disposed) return;
        setResult({
          request,
          state: {
            status: "error",
            message:
              error instanceof Error &&
              !(error instanceof TypeError) &&
              error.name !== "AbortError" &&
              error.message
                ? error.message
                : "기업정보에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.",
          },
        });
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [keyword, page, request]);
  return result?.request === request ? result.state : ({ status: "loading" } as State);
}
