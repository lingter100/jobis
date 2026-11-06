"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { coverLetterApi, type DraftSummary } from "./api";

export function useCoverLetters() {
  const { user, status } = useAuth();
  const owner = status === "authenticated" && user ? String(user.id) : null;
  const [result, setResult] = useState<{
    owner: string | null;
    data: DraftSummary[];
    error: string;
  }>({ owner: null, data: [], error: "" });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    coverLetterApi
      .list(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.some((row) => String(row.ownerId) !== owner))
          throw new Error("계정이 변경됐습니다. 새로고침해 주세요.");
        setResult({ owner, data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({
            owner,
            data: [],
            error: error instanceof Error ? error.message : "목록을 불러오지 못했습니다.",
          });
      });
    return () => controller.abort();
  }, [owner, retry]);
  return {
    data: owner && result.owner === owner ? result.data : [],
    error: owner && result.owner === owner ? result.error : "",
    loading: status === "loading" || (!!owner && result.owner !== owner),
    authenticated: !!owner,
    refresh: () => setRetry((v) => v + 1),
  };
}
