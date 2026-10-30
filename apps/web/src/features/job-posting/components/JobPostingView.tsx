"use client";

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
    return <p className="py-24 text-center text-sm text-[#777]">공고를 불러오는 중입니다…</p>;
  }
  if (state.status === "error") {
    return (
      <div>
        <EmptyState
          icon={FileSearch}
          title="공고를 불러오지 못했습니다"
          description={state.message}
          action={{ label: "채용공고 목록으로", href: returnHref }}
        />
        <div className="-mt-16 mb-16 text-center">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-primary/30 px-4 py-2 text-sm text-primary"
          >
            다시 불러오기
          </button>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="mx-auto w-full max-w-[1130px] px-4 pt-5">
        <Link href={returnHref} className="text-sm text-[#728093] hover:text-primary">
          ← 채용공고 목록
        </Link>
      </div>
      <JobPostingDetail key={state.data.id} posting={state.data} />
    </>
  );
}
