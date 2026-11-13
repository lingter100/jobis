import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import type { CommunityTopicRef } from "@/features/community/types";

/** 글 머리 줄의 "가명 > 주제"에서 주제 부분. 누르면 주제별 목록, 비로그인은 로그인 화면으로 간다. */
export function TopicLink({ topic, signedIn }: { topic: CommunityTopicRef; signedIn: boolean }) {
  return (
    <>
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-[#b5b6bb]" />
      <Link
        href={signedIn ? ROUTES.communityTopic(topic.id) : ROUTES.auth}
        className="truncate text-[#5c5e68] hover:underline"
      >
        <span className="sr-only">주제 </span>
        {topic.name}
      </Link>
    </>
  );
}
