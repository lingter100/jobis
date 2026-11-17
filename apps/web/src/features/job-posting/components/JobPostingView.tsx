"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { FileSearch } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/common/EmptyState";
import { postingReturnHref } from "../query";
import { useJobPosting } from "@/features/job-posting/api";
import { JobPostingDetail } from "@/features/job-posting/components/JobPostingDetail";

/** 수집한 공고의 상세. 정적 export라 빌드 시점에 경로를 만들 수 없어 화면에서 공고를 받아 그린다. */
export function JobPostingView() {
  const params = useSearchParams();
  const postingId = params.get("id");
  const returnHref = postingReturnHref(params.get("returnTo"));
  const state = useJobPosting(postingId);
  const title = state.status === "ready" ? state.data.title : null;
  useEffect(() => {
    // 공고는 화면에서 받아 오므로 탭 제목도 받은 뒤에 "채용공고 | 공고명"으로 바꾼다.
    if (title) document.title = `채용공고 | ${title}`;
  }, [title]);

  if (!postingId) {
    return (
      <EmptyState
        icon={FileSearch}
        title="공고를 찾을 수 없습니다"
        action={{ label: "채용공고 목록으로", href: returnHref }}
      />
    );
  }
  if (state.status === "loading") {
    return (
      <p role="status" className="py-24 text-center text-[13px] text-[#8a8c95]">
        공고를 불러오는 중입니다…
      </p>
    );
  }
  if (state.status === "error") {
    return (
      <EmptyState
        icon={FileSearch}
        title="공고를 불러오지 못했습니다"
        description={state.message}
        action={{ label: "채용공고 목록으로", href: returnHref }}
      >
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-9 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
        >
          다시 불러오기
        </button>
      </EmptyState>
    );
  }
  return (
    <>
      <div className="mx-auto w-full max-w-[1130px] px-4 pt-5">
        <Link href={returnHref} className="text-[13px] text-[#5c5e68] hover:text-[#1c1d22]">
          ← 채용공고 목록
        </Link>
      </div>
      <JobPostingDetail key={state.data.id} posting={state.data} />
    </>
  );
}
