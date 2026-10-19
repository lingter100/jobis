import type { Metadata } from "next";

import { Container } from "@/components/common/Container";
import { ActiveChatPostings } from "@/features/intern/components/ActiveChatPostings";
import { InternPostingSearch } from "@/features/intern/components/InternPostingSearch";

export const metadata: Metadata = {
  title: "인턴 채용공고",
};

export default function InternsPage() {
  return (
    <div className="flex-1">
      <h1 className="sr-only">인턴 채용공고</h1>
      <ActiveChatPostings />
      <Container size="content" className="pb-20">
        <InternPostingSearch />
      </Container>
    </div>
  );
}
