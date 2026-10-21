"use client";

import { useSearchParams } from "next/navigation";
import { FileSearch } from "lucide-react";

import { EmptyState } from "@/components/common/EmptyState";
import { ROUTES } from "@/constants/routes";
import { useJobPosting } from "@/features/job-posting/api";
import { JobPostingDetail } from "@/features/job-posting/components/JobPostingDetail";

/** 수집한 공고의 상세. 정적 export라 빌드 시점에 경로를 만들 수 없어 화면에서 공고를 받아 그린다. */
export function JobPostingView() {
  const postingId = useSearchParams().get("id");
  const state = useJobPosting(postingId);

  if (!postingId) {
    return (
      <EmptyState
        icon={FileSearch}
        title="공고를 찾을 수 없습니다"
        action={{ label: "채용달력으로", href: ROUTES.calendar }}
      />
    );
  }
  if (state.status === "loading") {
    return <p className="py-24 text-center text-sm text-[#777]">공고를 불러오는 중입니다…</p>;
  }
  if (state.status === "error") {
    return (
      <EmptyState
        icon={FileSearch}
        title="공고를 불러오지 못했습니다"
        description={state.message}
        action={{ label: "채용달력으로", href: ROUTES.calendar }}
      />
    );
  }
  return <JobPostingDetail posting={state.data} />;
}
