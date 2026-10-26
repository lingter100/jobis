import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import type { CommunityAuthor } from "@/features/community/types";
import { cn } from "@/lib/utils";

/** 작성자 가명. 누르면 그 사용자가 쓴 글 목록으로 가고, 비로그인은 로그인 화면으로 간다. */
export function AuthorLink({
  author,
  signedIn,
  className,
}: {
  author: CommunityAuthor;
  signedIn: boolean;
  className?: string;
}) {
  return (
    <Link
      href={signedIn ? ROUTES.communityMember(author.memberId) : ROUTES.auth}
      className={cn("truncate font-semibold text-[#333] hover:underline", className)}
    >
      {author.nickname}
    </Link>
  );
}
