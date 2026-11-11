import { Suspense } from "react";
import type { Metadata } from "next";

import { Container } from "@/components/common/Container";
import { JobPostingSearch } from "@/features/job-posting/components/JobPostingSearch";

export const metadata: Metadata = {
  title: "채용공고",
};

export default function JobsPage() {
  return (
    <div className="flex-1 bg-[#f6f8fa] [--posting-brand:#5187ad] [--posting-ink:#426f91] [--posting-tint:#e8f0f6]">
      <Container size="page" className="pb-20">
        {/* 검색어(?q=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
        <Suspense>
          <JobPostingSearch />
        </Suspense>
      </Container>
    </div>
  );
}
