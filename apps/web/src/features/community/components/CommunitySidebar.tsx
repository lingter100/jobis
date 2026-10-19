import Link from "next/link";
import { Heart } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { MOCK_COMMUNITY_NICKNAME, MOCK_POPULAR_POSTS } from "@/features/community/mocks/community";

/** PC 오른쪽: 내 닉네임 + 글쓰기, 지금 인기 있는 글 */
export function CommunitySidebar() {
  return (
    <aside className="hidden lg:sticky lg:top-[60px] lg:flex lg:flex-col lg:gap-4 lg:self-start">
      <section className="flex flex-col gap-2.5 rounded-lg border border-[#e5e5e5] bg-white p-4">
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className="size-9 shrink-0 rounded-full border border-[#e5e5e5] bg-gradient-to-br from-[#fde7ea] to-[#fff4f4]"
          />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#222]">
            {MOCK_COMMUNITY_NICKNAME}
          </span>
        </div>
        <Link
          href={ROUTES.comingSoon}
          className="flex h-8 w-full items-center justify-center rounded border border-primary/40 bg-accent text-[13px] text-primary hover:bg-primary/10"
        >
          글쓰기
        </Link>
      </section>

      <section className="rounded-lg border border-[#e5e5e5] bg-white px-4 pt-4 pb-5">
        <h2 className="text-sm text-[#777]">지금 인기 있는 글</h2>
        <ul className="mt-1 [&>li+li]:border-t [&>li+li]:border-[#eee]">
          {MOCK_POPULAR_POSTS.map((post) => (
            <li key={post.id}>
              <Link
                href={ROUTES.comingSoon}
                className="-mx-4 block px-4 pt-3.5 pb-3 hover:bg-[#fafafa]"
              >
                <h3 className="line-clamp-2 text-sm break-keep text-[#222]">
                  {post.isPoll && (
                    <>
                      <span className="text-primary">투표</span> ·{" "}
                    </>
                  )}
                  {post.title}
                </h3>
                <span className="mt-1.5 flex items-center gap-1.5 text-sm text-[#777]">
                  <span className="min-w-0 truncate">{post.author}</span>
                  <span aria-hidden className="size-0.5 shrink-0 rounded-full bg-[#ccc]" />
                  <span className="flex shrink-0 items-center gap-1">
                    <Heart aria-label="좋아요" className="size-3.5 fill-[#ccc] text-[#ccc]" />
                    {post.likeCount}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
