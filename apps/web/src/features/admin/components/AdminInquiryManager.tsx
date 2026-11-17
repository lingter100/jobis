"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ROUTES } from "@/constants/routes";
import { adminErrorMessage } from "@/features/admin/api";
import {
  adminInquiryApi,
  type AdminInquiryDetail,
  type AdminInquiryPage,
  type AdminInquirySummary,
} from "@/features/admin/inquiry-api";
import { AttachmentPicker } from "@/features/support/components/AttachmentPicker";
import {
  INQUIRY_STATUS_LABEL,
  INQUIRY_TYPES,
  INQUIRY_TYPE_LABEL,
  type InquiryAttachmentMeta,
  type InquiryAuthorType,
  type InquiryStatus,
  type InquiryType,
} from "@/features/support/inquiry-api";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

const STATUS_TABS: { label: string; value: InquiryStatus | null }[] = [
  { label: "전체", value: null },
  { label: "접수", value: "RECEIVED" },
  { label: "처리 중", value: "IN_PROGRESS" },
  { label: "답변 완료", value: "ANSWERED" },
  { label: "종료", value: "CLOSED" },
];

const STATUS_STYLE: Record<InquiryStatus, string> = {
  RECEIVED: "bg-[#fbeeea] text-[#b0452f]",
  IN_PROGRESS: "bg-[#f6f6f4] text-[#5c5e68]",
  ANSWERED: "bg-[#f1f1ee] text-primary",
  CLOSED: "bg-[#f1f1ee] text-[#5c5e68]",
};

function StatusBadge({ status }: { status: InquiryStatus }) {
  return (
    <span className={cn("rounded px-2 py-0.5 text-xs font-semibold", STATUS_STYLE[status])}>
      {INQUIRY_STATUS_LABEL[status]}
    </span>
  );
}

/** SC-30 문의 관리. 대화에 답변을 이어 쓰고 접수·처리 중·종료를 관리한다 (ADR-0073). */
export function AdminInquiryManager() {
  const [status, setStatus] = useState<InquiryStatus | null>(null);
  const [type, setType] = useState<InquiryType | null>(null);
  const [items, setItems] = useState<AdminInquirySummary[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [listError, setListError] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const applyPage = useCallback((nextPage: number, result: AdminInquiryPage) => {
    setItems((current) => (nextPage === 0 ? result.items : [...current, ...result.items]));
    setPage(nextPage);
    setHasNext(result.hasNext);
    setListError("");
  }, []);

  useEffect(() => {
    let active = true;
    adminInquiryApi.list(0, status, type).then(
      (result) => active && applyPage(0, result),
      (caught: unknown) => active && setListError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [applyPage, status, type]);

  const loadPage = async (nextPage: number) => {
    try {
      applyPage(nextPage, await adminInquiryApi.list(nextPage, status, type));
    } catch (caught) {
      setListError(adminErrorMessage(caught));
    }
  };

  /** 상세에서 답변·상태가 바뀌면 목록의 그 행도 맞춘다. 필터와 달라진 행은 다음 조회 때 빠진다. */
  const updateRow = (summary: AdminInquirySummary) =>
    setItems((current) => current.map((item) => (item.id === summary.id ? summary : item)));

  return (
    <section className="px-6 py-8">
      <h1 className="text-[15px] font-semibold text-navy">문의 관리</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        답변하면 답변 완료로 바뀌고, 사용자가 추가로 물으면 접수로 돌아와요. 답변 후 7일 동안 응답이
        없으면 자동으로 종료돼요.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="상태">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.label}
              type="button"
              role="tab"
              aria-selected={status === tab.value}
              onClick={() => {
                setStatus(tab.value);
                setSelectedId(null);
              }}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm",
                status === tab.value
                  ? "border-navy bg-navy text-white"
                  : "border-[#e2e2de] bg-white text-[#5c5e68] hover:bg-[#f6f6f4]",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <NativeSelect
          aria-label="유형"
          value={type ?? ""}
          onChange={(event) => {
            setType((event.target.value || null) as InquiryType | null);
            setSelectedId(null);
          }}
        >
          <option value="">전체 유형</option>
          {INQUIRY_TYPES.map((item) => (
            <option key={item} value={item}>
              {INQUIRY_TYPE_LABEL[item]}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="rounded border border-[#ececea] bg-white">
          {listError && (
            <p role="alert" className="px-4 py-3 text-sm text-[#b0452f]">
              {listError}
            </p>
          )}
          {!listError && items.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-[#5c5e68]">해당하는 문의가 없어요.</p>
          )}
          <ul>
            {items.map((item) => (
              <li key={item.id} className="border-b border-[#f0f0ee] last:border-b-0">
                <button
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    "block w-full px-4 py-3 text-left hover:bg-[#f6f6f4]",
                    selectedId === item.id && "bg-[#f6f6f4]",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <StatusBadge status={item.status} />
                    <span className="text-sm text-[#1c1d22]">{INQUIRY_TYPE_LABEL[item.type]}</span>
                  </span>
                  <span className="mt-1 block text-xs text-[#8a8c95]">
                    {item.inquiryNo} · 회원 #{item.memberId} · {formatDateTime(item.createdAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hasNext && (
            <div className="border-t border-[#ececea] p-3 text-center">
              <Button variant="outline" size="sm" onClick={() => void loadPage(page + 1)}>
                더 보기
              </Button>
            </div>
          )}
        </div>

        <div className="rounded border border-[#ececea] bg-white p-5">
          {selectedId === null ? (
            <p className="py-16 text-center text-sm text-[#5c5e68]">목록에서 문의를 골라 주세요.</p>
          ) : (
            <InquiryDetail key={selectedId} id={selectedId} onChange={updateRow} />
          )}
        </div>
      </div>
    </section>
  );
}

function InquiryDetail({
  id,
  onChange,
}: {
  id: number;
  onChange: (summary: AdminInquirySummary) => void;
}) {
  const [detail, setDetail] = useState<AdminInquiryDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    adminInquiryApi.get(id).then(
      (result) => active && setDetail(result),
      (caught: unknown) => active && setError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [id]);

  const reload = async () => {
    const result = await adminInquiryApi.get(id);
    setDetail(result);
    onChange(result);
  };

  if (error && !detail) {
    return (
      <p role="alert" className="text-sm text-[#b0452f]">
        {error}
      </p>
    );
  }
  if (!detail) return <p className="text-sm text-[#5c5e68]">불러오는 중...</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex items-center gap-2">
            <StatusBadge status={detail.status} />
            <span className="font-semibold text-navy">{detail.inquiryNo}</span>
            <span className="text-sm text-[#5c5e68]">{INQUIRY_TYPE_LABEL[detail.type]}</span>
          </p>
          <p className="mt-1 text-xs text-[#8a8c95]">
            회원 #{detail.memberId} · {detail.replyEmail ?? "안내 메일 없음"} · 접수{" "}
            {formatDateTime(detail.createdAt)}
          </p>
        </div>
        {detail.postingId && (
          <Button asChild variant="outline" size="sm">
            <a href={ROUTES.jobView(detail.postingId)} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden />
              해당 공고로 이동
            </a>
          </Button>
        )}
      </div>

      <div className="space-y-3 border-t border-[#f0f0ee] pt-4">
        <Bubble
          authorType="USER"
          label="사용자"
          body={detail.content}
          createdAt={detail.createdAt}
          inquiryId={detail.id}
          attachments={detail.attachments}
        />
        {detail.messages.map((message) => (
          <Bubble
            key={message.id}
            authorType={message.authorType}
            label={
              message.authorType === "ADMIN"
                ? `관리자 ${message.authorNickname ?? ""}`.trim()
                : "사용자"
            }
            body={message.body}
            createdAt={message.createdAt}
            inquiryId={detail.id}
            attachments={message.attachments}
          />
        ))}
      </div>

      {detail.status === "CLOSED" ? (
        <p className="rounded bg-[#f6f6f4] px-4 py-3 text-sm text-[#5c5e68]">
          종료된 문의예요
          {detail.closedAt && ` (${formatDateTime(detail.closedAt)})`}. 사유: {detail.closedReason}.
          종료 30일 뒤 문의·대화·첨부가 삭제돼요.
        </p>
      ) : (
        <>
          <AnswerForm inquiryId={detail.id} onSent={reload} />
          <StatusActions
            detail={detail}
            onChanged={async () => {
              await reload();
            }}
          />
        </>
      )}
    </div>
  );
}

function Bubble({
  authorType,
  label,
  body,
  createdAt,
  inquiryId,
  attachments,
}: {
  authorType: InquiryAuthorType;
  label: string;
  body: string;
  createdAt: string;
  inquiryId: number;
  attachments: InquiryAttachmentMeta[];
}) {
  const admin = authorType === "ADMIN";
  return (
    <div className={cn("flex", admin && "justify-end")}>
      <div
        className={cn(
          "max-w-[85%] rounded-md px-4 py-3",
          admin ? "border border-[#ececea] bg-[#f1f1ee]" : "bg-[#f6f6f4]",
        )}
      >
        <p className="text-xs text-[#8a8c95]">
          {label} · {formatDateTime(createdAt)}
        </p>
        <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap text-[#1c1d22]">{body}</p>
        {attachments.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {attachments.map((attachment) => (
              <li key={attachment.id}>
                <AdminAttachmentImage inquiryId={inquiryId} attachment={attachment} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** 답변 입력란. 열 때 만든 요청 ID를 실패해도 유지해 다시 보내도 한 번만 저장된다. */
function AnswerForm({ inquiryId, onSent }: { inquiryId: number; onSent: () => Promise<void> }) {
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
      await adminInquiryApi.answer(inquiryId, { clientRequestId: requestId, body }, files);
      setBody("");
      setFiles([]);
      setRequestId(crypto.randomUUID());
      await onSent();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2 border-t border-[#f0f0ee] pt-4">
      <label htmlFor={`answer-${inquiryId}`} className="text-sm font-medium text-[#1c1d22]">
        답변
      </label>
      <textarea
        id={`answer-${inquiryId}`}
        value={body}
        maxLength={5000}
        onChange={(event) => setBody(event.target.value)}
        placeholder="사용자에게 보낼 답변을 적어 주세요. 보낸 답변은 고칠 수 없어요."
        className="h-28 w-full resize-none rounded-md border border-[#e2e2de] px-3 py-2 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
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
          {pending ? "보내는 중..." : "답변 등록"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
          {error}
        </p>
      )}
    </form>
  );
}

/** 지금 상태에서 할 수 있는 처리만 보여준다. 종료에는 사유가 필요하다. */
function StatusActions({
  detail,
  onChanged,
}: {
  detail: AdminInquiryDetail;
  onChanged: () => Promise<void>;
}) {
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const change = async (next: InquiryStatus, closeReason?: string) => {
    setPending(true);
    setError("");
    try {
      await adminInquiryApi.changeStatus(detail.id, next, closeReason);
      setClosing(false);
      setReason("");
      await onChanged();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-2 border-t border-[#f0f0ee] pt-4">
      <div className="flex flex-wrap gap-2">
        {detail.status === "RECEIVED" && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => void change("IN_PROGRESS")}
          >
            처리 중으로
          </Button>
        )}
        {detail.status === "IN_PROGRESS" && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => void change("RECEIVED")}
          >
            접수로 되돌리기
          </Button>
        )}
        {!closing && (
          <Button variant="outline" size="sm" disabled={pending} onClick={() => setClosing(true)}>
            종료…
          </Button>
        )}
      </div>
      {closing && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="종료 사유"
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            placeholder="종료 사유 (예: 중복 문의, 해결 확인)"
            className="max-w-sm"
          />
          <Button
            variant="destructive"
            size="sm"
            disabled={pending || !reason.trim()}
            onClick={() => void change("CLOSED", reason)}
          >
            종료 확인
          </Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setClosing(false)}>
            취소
          </Button>
          <p className="w-full text-xs text-[#8a8c95]">
            종료하면 사용자와 관리자 모두 더 쓸 수 없고, 30일 뒤 삭제돼요.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
          {error}
        </p>
      )}
    </div>
  );
}

function AdminAttachmentImage({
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
    adminInquiryApi.attachment(inquiryId, attachment.id).then(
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
    return <span className="text-xs text-[#b0452f]">{attachment.originalName} 불러오기 실패</span>;
  }
  if (!src) return <span className="block size-24 animate-pulse rounded bg-[#f1f1ee]" />;
  return (
    <a href={src} target="_blank" rel="noreferrer" title={attachment.originalName}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 인증이 필요한 임시 주소라 이미지 최적화를 쓸 수 없다 */}
      <img
        src={src}
        alt={attachment.originalName}
        className="size-24 rounded border border-[#ececea] object-cover"
      />
    </a>
  );
}
