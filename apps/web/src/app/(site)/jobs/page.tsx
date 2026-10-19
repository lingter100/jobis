import { Suspense } from "react";
import type { Metadata } from "next";

import { Container } from "@/components/common/Container";
import { JobPostingSearch } from "@/features/job-posting/components/JobPostingSearch";

export const metadata: Metadata = {
  title: "채용공고",
};

export default function JobsPage() {
  return (
    <div className="flex-1 bg-gradient-to-b from-accent/70 to-white to-[320px]">
      <Container size="content" className="pb-20">
        <h1 className="sr-only">채용공고 검색</h1>
        {/* 검색어(?q=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
        <Suspense>
          <JobPostingSearch />
        </Suspense>
      </Container>
    </div>
  );
}
