import Link from "next/link";
import { UserRound } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { SectionHeader } from "@/features/home/components/SectionHeader";
import { MOCK_CHAT_ROOMS, MOCK_SUGGESTED_CHAT_ROOMS } from "@/features/home/mocks/home";

export function ChatRoomSection() {
  return (
    <section aria-label="불타오르는 채팅방">
      <SectionHeader title="불타오르는 채팅방 🔥" />

      <div className="mt-6 flex gap-6">
        <ul className="grid flex-1 grid-cols-2 gap-6 lg:grid-cols-3">
          {MOCK_CHAT_ROOMS.map((room) => (
            <li key={room.id} className="flex h-[278px] flex-col rounded-lg border border-[#ddd]">
              <div className="flex h-[62px] items-center justify-between border-b border-[#eee] px-5">
                <p className="font-semibold text-[#333]">{room.name}</p>
                <p className="flex items-center gap-1 text-sm text-primary">
                  <UserRound aria-hidden className="size-4" />
                  {room.memberCount.toLocaleString()}
                </p>
              </div>
              <ul className="flex flex-1 flex-col gap-3 overflow-hidden bg-ivory/50 px-6 py-4">
                {room.messages.map((message) => (
                  <li key={message.id}>
                    <p className="text-xs text-primary">{message.nickname}</p>
                    <p className="mt-1 flex items-end gap-2">
                      <span className="rounded-lg bg-white px-3 py-2 text-[13px] text-[#333]">
                        {message.text}
                      </span>
                      <span className="text-[11px] text-[#999]">{message.time}</span>
                    </p>
                  </li>
                ))}
              </ul>
              <Link
                href={ROUTES.comingSoon}
                className="m-3 flex h-10 items-center justify-center rounded-md border border-[#ddd] text-sm text-[#333]"
              >
                채팅방 입장
              </Link>
            </li>
          ))}
        </ul>

        <SuggestionPanel title="이 채팅방은 어때요?" items={MOCK_SUGGESTED_CHAT_ROOMS} />
      </div>
    </section>
  );
}

export function SuggestionPanel({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="hidden w-[280px] shrink-0 rounded-lg bg-ivory p-5 lg:block">
      <p className="font-semibold text-[#333]">{title}</p>
      <ul className="mt-6 flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item}>
            <Link
              href={ROUTES.comingSoon}
              className="block rounded-full border border-[#ddd] bg-white px-3 py-1.5 text-[13px] text-[#333]"
            >
              {item}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
