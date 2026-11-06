"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { AttachmentPicker } from "@/features/support/components/AttachmentPicker";
import { InquiryDialog } from "@/features/support/components/InquiryDialog";
import {
  INQUIRY_STATUS_LABEL,
  INQUIRY_TYPE_LABEL,
  inquiryApi,
  inquiryErrorMessage,
  type InquiryAttachmentMeta,
  type InquiryAuthorType,
  type InquiryStatus,
  type MyInquiryDetail,
  type MyInquiryPage,
  type MyInquirySummary,
} from "@/features/support/inquiry-api";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<InquiryStatus, string> = {
  RECEIVED: "bg-[#eee] text-[#555]",
  IN_PROGRESS: "bg-amber-100 text-amber-800",
  ANSWERED: "bg-primary/10 text-primary",
  CLOSED: "bg-[#eee] text-[#888]",
};

/**
 * 내 문의 내역. 본인 문의만 보이고, 펼치면 내용·답변·첨부를 불러온다 (WF-SUP-03). openInquiryId를 주면(답변 알림에서
 * 들어온 경우) 그 문의를 펼친 채로 시작한다.
 */
export function MyInquiries({ openInquiryId = null }: { openInquiryId?: number | null }) {
  const { status } = useAuth();
  if (status === "loading") {
    return <p className="py-16 text-center text-sm text-[#777]">불러오는 중...</p>;
  }
  if (status !== "authenticated") {
    return (
      <div className="py-16 text-center text-sm text-[#555]">
        로그인하면 내 문의 내역을 볼 수 있어요.
        <Link href={ROUTES.auth} className="mt-4 block font-semibold text-primary underline">
          로그인하러 가기
        </Link>
      </div>
    );
  }
  return <InquiryList initialOpenId={openInquiryId} />;
}

function InquiryList({ initialOpenId }: { initialOpenId: number | null }) {
  const [items, setItems] = useState<MyInquirySummary[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [openId, setOpenId] = useState<number | null>(initialOpenId);

  const apply = useCallback((nextPage: number, result: MyInquiryPage) => {
    setItems((current) => (nextPage === 0 ? result.items : [...current, ...result.items]));
    setPage(nextPage);
    setHasNext(result.hasNext);
    setState("ready");
  }, []);

  useEffect(() => {
    let active = true;
    inquiryApi.mine(0).then(
      (result) => active && apply(0, result),
      () => active && setState("error"),
    );
    return () => {
      active = false;
    };
  }, [apply]);

  const loadMore = async () => {
    setState("loading");
    try {
      apply(page + 1, await inquiryApi.mine(page + 1));
    } catch {
      setState("error");
    }
  };

  return (
    <div>
      <div className="mb-4 flex justify-end">
        <InquiryDialog trigger={<Button>새 문의</Button>} />
      </div>
      {state === "ready" && items.length === 0 && (
        <p className="border-t border-[#333] py-16 text-center text-sm text-[#777]">
          보낸 문의가 없어요.
        </p>
      )}
      {items.length > 0 && (
        <ul className="border-t border-[#333]">
          {items.map((item) => (
            <li key={item.id} className="border-b border-[#e5e5e5]">
              <button
                type="button"
                aria-expanded={openId === item.id}
                onClick={() => setOpenId(openId === item.id ? null : item.id)}
                className="flex w-full items-center gap-3 px-2 py-4 text-left hover:bg-ivory"
              >
                <span
                  className={cn(
                    "shrink-0 rounded px-2 py-0.5 text-xs font-semibold",
                    STATUS_STYLE[item.status],
                  )}
                >
                  {INQUIRY_STATUS_LABEL[item.status]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-[#333]">{INQUIRY_TYPE_LABEL[item.type]}</span>
                  <span className="mt-0.5 block text-xs text-[#888]">
                    {item.inquiryNo} · {formatDateTime(item.createdAt)}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "size-5 shrink-0 text-[#999] transition-transform",
                    openId === item.id && "rotate-180",
                  )}
                />
              </button>
              {openId === item.id && (
                <InquiryDetail
                  id={item.id}
                  onStatusChange={(status) =>
                    setItems((current) =>
                      current.map((entry) => (entry.id === item.id ? { ...entry, status } : entry)),
                    )
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {state === "loading" && (
        <p className="py-10 text-center text-sm text-[#777]">불러오는 중...</p>
      )}
      {state === "error" && (
        <p role="alert" className="py-10 text-center text-sm text-red-700">
          문의 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.
        </p>
      )}
      {state === "ready" && hasNext && (
        <div className="mt-6 text-center">
          <Button variant="outline" onClick={() => void loadMore()}>
            더 보기
          </Button>
        </div>
      )}
    </div>
  );
}

/** 첫 질문과 그 뒤 대화를 시간순으로 보여주고, 종료 전이면 추가 질문을 받는다 (ADR-0073). */
function InquiryDetail({
  id,
  onStatusChange,
}: {
  id: number;
  onStatusChange: (status: InquiryStatus) => void;
}) {
  const [detail, setDetail] = useState<MyInquiryDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    inquiryApi.detail(id).then(
      (result) => active && setDetail(result),
      (caught: unknown) => active && setError(inquiryErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [id]);

  const reload = async () => {
    const result = await inquiryApi.detail(id);
    setDetail(result);
    onStatusChange(result.status);
  };

  if (error) {
    return (
      <p role="alert" className="px-2 pb-5 text-sm text-red-700">
        {error}
      </p>
    );
  }
  if (!detail) return <p className="px-2 pb-5 text-sm text-[#777]">불러오는 중...</p>;

  return (
    <div className="space-y-3 px-2 pb-6">
      <Bubble
        authorType="USER"
        body={detail.content}
        createdAt={detail.createdAt}
        inquiryId={detail.id}
        attachments={detail.attachments}
      >
        {detail.postingUrl && (
          <a
            href={detail.postingUrl}
            className="mt-2 block text-xs text-primary underline"
            target="_blank"
            rel="noreferrer"
          >
            신고한 공고 보기
          </a>
        )}
      </Bubble>
      {detail.messages.map((message) => (
        <Bubble
          key={message.id}
          authorType={message.authorType}
          body={message.body}
          createdAt={message.createdAt}
          inquiryId={detail.id}
          attachments={message.attachments}
        />
      ))}
      {detail.messages.length === 0 && (
        <p className="text-sm text-[#777]">아직 답변이 없어요. 확인하는 대로 답변을 남길게요.</p>
      )}

      {detail.status === "CLOSED" ? (
        <p className="rounded-lg bg-[#f5f5f5] px-4 py-3 text-sm text-[#555]">
          종료된 문의예요{detail.closedAt && ` (${formatDateTime(detail.closedAt)})`}. 더 궁금한
          점은 새 문의로 보내 주세요. 종료 30일 뒤 문의 내용이 삭제돼요.
        </p>
      ) : (
        <FollowUpForm inquiryId={detail.id} onSent={reload} />
      )}
    </div>
  );
}

function Bubble({
  authorType,
  body,
  createdAt,
  inquiryId,
  attachments,
  children,
}: {
  authorType: InquiryAuthorType;
  body: string;
  createdAt: string;
  inquiryId: number;
  attachments: InquiryAttachmentMeta[];
  children?: React.ReactNode;
}) {
  const admin = authorType === "ADMIN";
  return (
    <div className={cn("flex", admin && "justify-end")}>
      <div
        className={cn(
          "max-w-[85%] rounded-lg px-4 py-3",
          admin ? "border border-primary/30 bg-primary/5" : "bg-[#fafafa]",
        )}
      >
        <p className="text-xs text-[#888]">
          {admin ? "잡이스 답변" : "내 질문"} · {formatDateTime(createdAt)}
        </p>
        <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap text-[#333]">{body}</p>
        {children}
        {attachments.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {attachments.map((attachment) => (
              <li key={attachment.id}>
                <AttachmentImage inquiryId={inquiryId} attachment={attachment} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** 추가 질문 입력란. 열 때 만든 요청 ID를 실패해도 유지해 다시 보내도 한 번만 저장된다. */
function FollowUpForm({ inquiryId, onSent }: { inquiryId: number; onSent: () => Promise<void> }) {
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!body.trim() || pending) return;
    setPending(true);
    setError("");
    try {
      await inquiryApi.followUp(inquiryId, { clientRequestId: requestId, body }, files);
      setBody("");
      setFiles([]);
      setRequestId(crypto.randomUUID());
      await onSent();
    } catch (caught) {
      setError(inquiryErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2 border-t border-[#eee] pt-4">
      <label htmlFor={`follow-up-${inquiryId}`} className="text-sm font-medium text-[#333]">
        추가 질문
      </label>
      <textarea
        id={`follow-up-${inquiryId}`}
        value={body}
        maxLength={5000}
        onChange={(event) => setBody(event.target.value)}
        placeholder="답변을 보고 더 궁금한 점을 적어 주세요."
        className="h-24 w-full resize-none rounded border border-[#ddd] px-3 py-2 text-sm text-[#222] focus:border-navy focus:outline-none"
      />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <AttachmentPicker
          compact
          files={files}
          onChange={(next) => {
            setError("");
            setFiles(next);
          }}
          onError={setError}
          disabled={pending}
        />
        <Button type="submit" disabled={pending || !body.trim()}>
          {pending ? "보내는 중..." : "보내기"}
        </Button>
      </div>
      <p className="text-xs text-[#888]">
        이미지는 글마다 3개, 각 2MB까지, 문의 하나에 모두 10개까지 올릴 수 있어요.
      </p>
      {error && (
        <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}

/** 첨부 이미지는 로그인 쿠키로 받아 화면 안의 임시 주소로만 보여준다. */
function AttachmentImage({
  inquiryId,
  attachment,
}: {
  inquiryId: number;
  attachment: InquiryAttachmentMeta;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    let active = true;
    inquiryApi.attachment(inquiryId, attachment.id).then(
      (blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      },
      () => active && setFailed(true),
    );
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [inquiryId, attachment.id]);

  if (failed) {
    return <span className="text-xs text-red-700">{attachment.originalName} 불러오기 실패</span>;
  }
  if (!src) return <span className="block size-24 animate-pulse rounded bg-[#eee]" />;
  return (
    <a href={src} target="_blank" rel="noreferrer" title={attachment.originalName}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 인증이 필요한 임시 주소라 이미지 최적화를 쓸 수 없다 */}
      <img
        src={src}
        alt={attachment.originalName}
        className="size-24 rounded border border-[#e5e5e5] object-cover"
      />
    </a>
  );
}
