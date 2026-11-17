"use client";

import { useEffect, useState } from "react";

import { personalErrorMessage, personalRequest } from "@/features/personal-api";
import { currentProgressJobs, type ProgressJob } from "./progress";

/** 호출 화면을 계정별로 마운트한다. 중첩 조회 없이 현재 계정의 상태만 갱신한다. */
export function useInputProgress(ownerId: string) {
  const [value, setValue] = useState<{
    jobs: ProgressJob[];
    checkedAt: number | null;
    error: string;
  }>({ jobs: [], checkedAt: null, error: "" });
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const jobs = await personalRequest<ProgressJob[]>(
          "/automation-input/jobs",
          controller.signal,
        );
        if (!controller.signal.aborted)
          setValue({ jobs: currentProgressJobs(jobs, ownerId), checkedAt: Date.now(), error: "" });
      } catch (error) {
        if (!controller.signal.aborted)
          setValue((old) => ({ ...old, error: personalErrorMessage(error) }));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void load(), 5000);
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [ownerId, reload]);
  return { ...value, refresh: () => setReload((count) => count + 1) };
}
