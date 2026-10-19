"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Search, Share2, X } from "lucide-react";

import { MOCK_SIGNED_IN_USER } from "@/components/layout/account";
import { closeChatPanel, useChatPanelOpen } from "@/features/chat/chat-panel-store";
import {
  MOCK_CHAT_MESSAGES,
  MOCK_CHAT_ROOMS,
  MOCK_HR_ANSWERS,
  MOCK_LIVELY_ROOM_IDS,
  MOCK_MY_CHAT_ROOM_IDS,
  findChatRoom,
  type ChatMessage,
  type ChatRoom,
} from "@/features/chat/mocks/chat-rooms";
import { JOB_CATEGORIES } from "@/features/job-posting/constants";
import { cn } from "@/lib/utils";

type View = { type: "home" } | { type: "myChats" } | { type: "room"; roomId: string; from: View };

const LIVELY_PAGE_SIZE = 2;

/** 헤더 아래 오른쪽에서 열리는 채팅 창 (모바일은 화면 전체 폭) */
export function ChatPanel() {
  const open = useChatPanelOpen();
  const [view, setView] = useState<View>({ type: "home" });

  // Esc로 닫는다.
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeChatPanel();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open]);

  const openRoom = (roomId: string) => setView({ type: "room", roomId, from: view });

  return (
    <aside
      aria-label="채팅"
      aria-hidden={!open}
      inert={!open}
      className={cn(
        "fixed top-[52px] right-0 z-30 flex h-[calc(100dvh-52px)] w-full flex-col border-l border-[#ddd] bg-[#f5f5f5] transition-transform duration-500 sm:w-[360px]",
        open ? "translate-x-0" : "translate-x-full",
      )}
    >
      {view.type === "home" && (
        <ChatHome onOpenRoom={openRoom} onShowMyChats={() => setView({ type: "myChats" })} />
      )}
      {view.type === "myChats" && (
        <MyChatList onBack={() => setView({ type: "home" })} onOpenRoom={openRoom} />
      )}
      {view.type === "room" && (
        <ChatRoomView
          key={view.roomId}
          room={findChatRoom(view.roomId)}
          onBack={() => setView(view.from)}
        />
      )}
    </aside>
  );
}

function ChatHome({
  onOpenRoom,
  onShowMyChats,
}: {
  onOpenRoom: (roomId: string) => void;
  onShowMyChats: () => void;
}) {
  const [category, setCategory] = useState<string>(JOB_CATEGORIES[0]);
  const [livelyPage, setLivelyPage] = useState(0);

  const myRooms = MOCK_MY_CHAT_ROOM_IDS.flatMap((id) => findChatRoom(id) ?? []);
  const categoryRooms = MOCK_CHAT_ROOMS.filter((room) => room.jobCategory === category);
  const livelyRooms = MOCK_LIVELY_ROOM_IDS.flatMap((id) => findChatRoom(id) ?? []);
  const livelyPageCount = Math.ceil(livelyRooms.length / LIVELY_PAGE_SIZE);
  const popularRooms = [...MOCK_CHAT_ROOMS].sort((a, b) => b.memberCount - a.memberCount);

  return (
    <>
      <PanelHeader title="채팅" />
      <div className="relative flex-1 overflow-y-auto">
        <section className="mb-1 bg-white pt-5 pb-3">
          <div className="flex items-center justify-between px-4 pb-3 text-sm">
            <p>
              <span className="mr-1 text-[#555]">내 채팅</span>
              <span className="text-primary">{myRooms.length}</span>
            </p>
            <button
              type="button"
              onClick={onShowMyChats}
              className="flex items-center text-xs text-[#555]"
            >
              더 보기
              <ChevronRight aria-hidden className="ml-1 size-4 text-[#999]" />
            </button>
          </div>
          <ul>
            {myRooms.map((room) => (
              <li key={room.id}>
                <RoomRow room={room} showLastMessage onClick={() => onOpenRoom(room.id)} />
              </li>
            ))}
          </ul>
        </section>

        <section className="mb-1 bg-white pt-5 pb-3">
          <p className="px-4 pb-3 text-sm text-[#555]">직무별 인기 기업 채팅방 ✔️</p>
          <ul className="flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-2">
            {JOB_CATEGORIES.map((item) => (
              <li key={item} className="shrink-0">
                <button
                  type="button"
                  aria-pressed={category === item}
                  onClick={() => setCategory(item)}
                  className={cn(
                    "rounded border px-2 py-2 text-sm whitespace-nowrap",
                    category === item
                      ? "border-primary/50 bg-accent text-[#222]"
                      : "border-[#eee] text-[#555]",
                  )}
                >
                  {item}
                </button>
              </li>
            ))}
          </ul>
          <ul>
            {categoryRooms.map((room) => (
              <li key={room.id}>
                <RoomRow room={room} onClick={() => onOpenRoom(room.id)} />
              </li>
            ))}
            {categoryRooms.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-[#999]">아직 채팅방이 없어요.</li>
            )}
          </ul>
        </section>

        <section className="mb-1 bg-white px-4 pt-5 pb-6">
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="text-[#555]">최근 대화가 활발한 채팅방 💬</span>
            <Pager page={livelyPage} pageCount={livelyPageCount} onChange={setLivelyPage} />
          </div>
          <ul className="grid grid-cols-2 gap-2">
            {livelyRooms
              .slice(livelyPage * LIVELY_PAGE_SIZE, (livelyPage + 1) * LIVELY_PAGE_SIZE)
              .map((room) => (
                <li key={room.id}>
                  <button
                    type="button"
                    onClick={() => onOpenRoom(room.id)}
                    className="w-full rounded-lg border border-[#eee] p-3 text-left shadow-sm"
                  >
                    <p className="mb-1 truncate font-semibold text-[#333]">{room.name}</p>
                    <p className="mb-2 text-sm text-[#777]">
                      {room.memberCount.toLocaleString("ko-KR")}명 참여
                    </p>
                    <p className="line-clamp-2 h-[52px] rounded-xl bg-accent px-3 py-2 text-xs text-[#333]">
                      {room.lastMessage}
                    </p>
                  </button>
                </li>
              ))}
          </ul>
        </section>

        <section className="mb-1 bg-white px-4 pt-5 pb-6">
          <p className="mb-3 text-sm text-[#555]">인사담당자에게 무엇이든 물어보세요 🗣️</p>
          <ul className="flex flex-col gap-2">
            {MOCK_HR_ANSWERS.map((item, index) => (
              <li key={item.manager}>
                <button
                  type="button"
                  onClick={() => onOpenRoom(item.roomId)}
                  className={cn(
                    "w-full rounded-lg border px-4 py-3 text-left shadow-sm",
                    index % 2 === 0
                      ? "border-primary/20 bg-accent hover:bg-primary/10"
                      : "border-navy/15 bg-[#f1f1f7] hover:bg-[#e8e8f1]",
                  )}
                >
                  <p className="mb-1 line-clamp-2 text-sm text-[#333]">{item.answer}</p>
                  <p className="flex items-center text-xs text-[#777]">
                    {item.manager}
                    <ChevronRight aria-hidden className="ml-1 size-4 text-[#999]" />
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-white pt-5 pb-5">
          <p className="mb-2 px-4 text-sm text-[#333]">인기 채팅방 🔥</p>
          <ul>
            {popularRooms.map((room) => (
              <li key={room.id}>
                <RoomRow room={room} onClick={() => onOpenRoom(room.id)} />
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* 오른쪽 가운데 떠 있는 바로가기. 채팅방 검색·만들기는 채팅 기능 연동 시 붙인다. */}
      <div className="absolute top-1/2 right-1 flex -translate-y-1/2 flex-col gap-1 rounded-lg border border-[#eee] bg-white p-1 text-[10px] text-[#555] shadow-md">
        <FloatingAction icon="🔎" label="채팅찾기" />
        <FloatingAction icon="➕" label="만들기" />
      </div>
    </>
  );
}

function MyChatList({
  onBack,
  onOpenRoom,
}: {
  onBack: () => void;
  onOpenRoom: (roomId: string) => void;
}) {
  const myRooms = MOCK_MY_CHAT_ROOM_IDS.flatMap((id) => findChatRoom(id) ?? []);
  return (
    <>
      <PanelHeader
        title={
          <>
            내 채팅 <span className="text-primary">{myRooms.length}</span>
          </>
        }
        onBack={onBack}
      />
      <ul className="flex-1 overflow-y-auto bg-white pb-6">
        {myRooms.map((room) => (
          <li key={room.id}>
            <RoomRow room={room} showLastMessage onClick={() => onOpenRoom(room.id)} />
          </li>
        ))}
      </ul>
    </>
  );
}

function ChatRoomView({ room, onBack }: { room?: ChatRoom; onBack: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>(MOCK_CHAT_MESSAGES);
  const [draft, setDraft] = useState("");
  const nickname = MOCK_SIGNED_IN_USER.nickname;

  // 전송은 채팅 서버 연동 전까지 화면에만 추가한다.
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setMessages([
      ...messages,
      { id: `local-${messages.length}`, nickname, text, time: "방금", isMine: true },
    ]);
    setDraft("");
  };

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-[52px] shrink-0 items-center justify-between border-b border-[#ddd] pr-4 pl-2">
        <div className="flex min-w-0 items-center">
          <IconButton label="뒤로가기" onClick={onBack}>
            <ChevronLeft aria-hidden className="size-6 text-[#999]" />
          </IconButton>
          <span className="ml-2 max-w-[152px] truncate font-semibold text-[#222]">
            {room?.name}
          </span>
          <span className="ml-1 text-sm">👥</span>
          <span className="ml-1 font-semibold text-primary">
            {room?.memberCount.toLocaleString("ko-KR")}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <IconButton label="채팅 검색">
            <Search aria-hidden className="size-5 text-[#999]" />
          </IconButton>
          <IconButton label="채팅 공유">
            <Share2 aria-hidden className="size-5 text-[#999]" />
          </IconButton>
        </div>
      </div>

      <ol aria-label="대화 내용" className="flex flex-1 flex-col gap-3 overflow-y-auto px-3 py-6">
        {messages.map((message) => (
          <li
            key={message.id}
            className={cn("flex flex-col", message.isMine ? "items-end" : "items-start")}
          >
            {!message.isMine && (
              <span className="mb-1 text-xs text-[#777]">{message.nickname}</span>
            )}
            <span className={cn("flex items-end gap-1", message.isMine && "flex-row-reverse")}>
              <span
                className={cn(
                  "max-w-[240px] rounded-xl px-3 py-2 text-sm break-words",
                  message.isMine ? "bg-primary text-white" : "bg-[#f1f1f1] text-[#222]",
                )}
              >
                {message.text}
              </span>
              <time className="shrink-0 text-[10px] text-[#999]">{message.time}</time>
            </span>
          </li>
        ))}
      </ol>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        className="h-[100px] shrink-0 bg-[#f5f5f5] p-3"
      >
        <label htmlFor="chat-message" className="mb-1 block text-xs font-semibold text-[#222]">
          {nickname}
        </label>
        <textarea
          id="chat-message"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
          placeholder={`${nickname}(으)로 대화해 보세요`}
          className="h-[52px] w-full resize-none rounded border border-[#ccc] bg-white px-3 py-2 text-sm text-[#222] placeholder:text-[#999] focus:border-navy focus:outline-none"
        />
      </form>
    </div>
  );
}

function PanelHeader({ title, onBack }: { title: ReactNode; onBack?: () => void }) {
  return (
    <div className="relative flex h-[52px] shrink-0 items-center justify-center border-b border-[#ddd] bg-white font-semibold text-[#222] shadow-sm">
      {onBack && (
        <span className="absolute left-2">
          <IconButton label="뒤로가기" onClick={onBack}>
            <ChevronLeft aria-hidden className="size-6 text-[#999]" />
          </IconButton>
        </span>
      )}
      <h2>{title}</h2>
      <button
        type="button"
        aria-label="채팅 닫기"
        onClick={closeChatPanel}
        className="absolute right-4"
      >
        <X aria-hidden className="size-6 text-[#999]" />
      </button>
    </div>
  );
}

function RoomRow({
  room,
  showLastMessage,
  onClick,
}: {
  room: ChatRoom;
  showLastMessage?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center px-4 text-left hover:bg-[#fafafa]"
    >
      <span
        aria-hidden
        className={cn(
          "mr-2 flex size-8 shrink-0 items-center justify-center rounded text-sm font-bold",
          room.isCompany ? "bg-ivory text-navy" : "bg-accent text-primary",
        )}
      >
        {room.isCompany ? room.name.charAt(0) : "#"}
      </span>
      <span className="min-w-0 flex-1 border-b border-[#f3f3f3] py-3">
        <span className="flex items-center">
          <span className="mr-1 max-w-[175px] truncate text-[#333]">{room.name}</span>
          <span className="text-sm text-[#777]">{room.memberCount.toLocaleString("ko-KR")}명</span>
        </span>
        {showLastMessage && (
          <span className="block truncate text-xs text-[#777]">{room.lastMessage}</span>
        )}
      </span>
    </button>
  );
}

function Pager({
  page,
  pageCount,
  onChange,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  return (
    <span className="flex items-center text-xs">
      <button
        type="button"
        aria-label="이전 채팅방 목록 보기"
        disabled={page === 0}
        onClick={() => onChange(page - 1)}
        className="disabled:opacity-40"
      >
        <ChevronLeft aria-hidden className="size-5 text-[#999]" />
      </button>
      <span className="w-[27px] text-center">
        <span className="text-[#222]">{page + 1}</span>
        <span className="text-[#777]"> / {pageCount}</span>
      </span>
      <button
        type="button"
        aria-label="다음 채팅방 목록 보기"
        disabled={page >= pageCount - 1}
        onClick={() => onChange(page + 1)}
        className="disabled:opacity-40"
      >
        <ChevronRight aria-hidden className="size-5 text-[#999]" />
      </button>
    </span>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-10 items-center justify-center rounded hover:bg-[#fafafa]"
    >
      {children}
    </button>
  );
}

function FloatingAction({ icon, label }: { icon: string; label: string }) {
  return (
    <button
      type="button"
      className="flex size-10 flex-col items-center justify-center rounded hover:bg-[#fafafa]"
    >
      <span aria-hidden>{icon}</span>
      {label}
    </button>
  );
}
