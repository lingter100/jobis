"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { communityApi } from "@/features/community/api";
import type { CommunityBlockedMember } from "@/features/community/types";

const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** 차단 목록 관리(/community/blocks): 차단한 사용자와 차단한 날, 해제 */
export function BlockListView() {
  const { status } = useAuth();
  const [items, setItems] = useState<CommunityBlockedMember[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [unblockError, setUnblockError] = useState<string | null>(null);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    communityApi.getBlocks().then(
      (response) => {
        if (!active) return;
        setItems(response.items);
        setFailed(false);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [status]);

  async function unblock(member: CommunityBlockedMember) {
    if (pendingId !== null) return;
    setPendingId(member.memberId);
    setUnblockError(null);
    try {
      await communityApi.unblock(member.memberId);
      setItems((prev) => prev?.filter((item) => item.memberId !== member.memberId) ?? prev);
    } catch {
      setUnblockError(`${member.nickname}님의 차단을 해제하지 못했어요. 다시 시도해 주세요.`);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div>
      <Link
        href={ROUTES.community}
        className="inline-flex items-center gap-0.5 text-sm text-[#777] hover:text-[#333]"
      >
        <ChevronLeft aria-hidden className="size-4" />
        커뮤니티
      </Link>
      <h1 className="mt-4 text-xl font-bold text-[#222]">차단한 사용자</h1>
      <p className="mt-1 mb-6 text-sm text-[#777]">
        차단한 사용자의 글과 댓글은 보이지 않아요. 해제하면 다시 볼 수 있어요.
      </p>

      {status === "loading" && <ListSkeleton />}

      {status !== "loading" && status !== "authenticated" && (
        <div className="rounded-lg border border-[#e5e5e5] px-6 py-16 text-center">
          <p className="font-semibold text-[#333]">로그인 후 차단 목록을 볼 수 있어요.</p>
          <Link
            href={ROUTES.auth}
            className="mt-4 inline-flex h-10 items-center rounded bg-primary px-6 text-sm font-semibold text-white hover:bg-primary/90"
          >
            로그인
          </Link>
        </div>
      )}

      {status === "authenticated" && failed && (
        <p className="py-16 text-center text-sm text-[#777]">차단 목록을 불러오지 못했어요.</p>
      )}
      {status === "authenticated" && !failed && items === null && <ListSkeleton />}
      {status === "authenticated" && items?.length === 0 && (
        <p className="py-16 text-center text-sm text-[#777]">차단한 사용자가 없어요.</p>
      )}
      {status === "authenticated" && items && items.length > 0 && (
        <ul className="divide-y divide-[#eee] border-y border-[#eee]">
          {items.map((member) => (
            <li key={member.memberId} className="flex items-center justify-between gap-3 py-4">
              <div className="min-w-0">
                <p className="truncate font-semibold text-[#333]">{member.nickname}</p>
                <p className="text-[13px] text-[#999]">
                  <time dateTime={member.blockedAt}>
                    {dateFormatter.format(new Date(member.blockedAt))}
                  </time>{" "}
                  차단
                </p>
              </div>
              <button
                type="button"
                onClick={() => unblock(member)}
                disabled={pendingId !== null}
                className="h-9 shrink-0 rounded border border-[#e5e5e5] px-4 text-sm text-[#333] hover:bg-[#f5f5f5] disabled:text-[#999]"
              >
                {pendingId === member.memberId ? "해제 중…" : "차단 해제"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {unblockError && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {unblockError}
        </p>
      )}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-label="차단 목록 불러오는 중" className="flex flex-col gap-3">
      {[0, 1].map((key) => (
        <div key={key} className="h-14 animate-pulse rounded bg-[#f5f5f5]" />
      ))}
    </div>
  );
}
