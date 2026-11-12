"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CircleCheck, CircleX, Info } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { AttachmentPicker } from "@/features/support/components/AttachmentPicker";
import {
  INQUIRY_ATTACHMENT,
  INQUIRY_TYPES,
  INQUIRY_TYPE_LABEL,
  inquiryApi,
  inquiryErrorMessage,
  type InquiryReceipt,
  type InquiryType,
} from "@/features/support/inquiry-api";
import { cn } from "@/lib/utils";

/** 공고 오류 신고로 열 때 함께 보낼 공고 (WF-JOB-09) */
export type InquiryPosting = {
  id: string;
  title: string;
};

type InquiryDialogProps = {
  /** 누르면 문의 창이 열리는 요소 (버튼·링크) */
  trigger?: ReactNode;
  /** 바깥에서 열고 닫을 때 (프로필 메뉴처럼 트리거가 먼저 사라지는 경우) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 있으면 유형을 "채용공고"로 정하고 공고 ID·상세 주소를 함께 보낸다 */
  posting?: InquiryPosting;
};

/** 문의 등록 창. 창을 열 때마다 새 요청 ID를 만들어, 실패 후 다시 보내도 한 건만 접수되게 한다. */
export function InquiryDialog({ trigger, open, onOpenChange, posting }: InquiryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="max-h-[90vh] overflow-y-auto px-5 pt-6 pb-5 sm:max-w-[560px] md:px-6">
        <InquiryBody posting={posting} />
      </DialogContent>
    </Dialog>
  );
}

function InquiryBody({ posting }: { posting?: InquiryPosting }) {
  const { status } = useAuth();
  if (status === "authenticated") return <InquiryForm posting={posting} />;
  return (
    <div>
      <DialogTitle className="text-[15px] font-semibold text-[#1c1d22]">문의</DialogTitle>
      <DialogDescription className="mt-2 text-[13px] text-[#5c5e68]">
        {status === "loading"
          ? "로그인 상태를 확인하고 있어요."
          : "문의는 로그인한 회원만 보낼 수 있어요. 답변도 로그인 후 내 문의 내역에서 확인해요."}
      </DialogDescription>
      {status !== "loading" && (
        <Link
          href={ROUTES.auth}
          className="mt-5 flex h-9 w-full items-center justify-center rounded-md bg-[#1c1d22] text-[13px] font-semibold text-white hover:bg-[#33353d]"
        >
          로그인하러 가기
        </Link>
      )}
    </div>
  );
}

function InquiryForm({ posting }: { posting?: InquiryPosting }) {
  const { user } = useAuth();
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [type, setType] = useState<InquiryType | "">(posting ? "JOB_POSTING" : "");
  const [content, setContent] = useState("");
  const [emailOverride, setEmailOverride] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<InquiryReceipt | null>(null);
  const email = emailOverride ?? user?.email ?? "";

  // 이메일은 선택이다. 적으면 답변이 등록됐다는 안내 메일만 보낸다(답변 본문 미포함).
  const canSubmit = Boolean(type && content.trim() && agreed && !pending);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!type || !canSubmit) return;
    setPending(true);
    setError("");
    try {
      const reported =
        posting && type === "JOB_POSTING"
          ? {
              postingId: posting.id,
              postingUrl: `${window.location.origin}${ROUTES.jobView(posting.id)}`,
            }
          : {};
      const result = await inquiryApi.submit(
        {
          clientRequestId: requestId,
          type,
          content,
          replyEmail: email.trim() || undefined,
          privacyAgreed: agreed,
          ...reported,
        },
        files,
      );
      setReceipt(result);
    } catch (caught) {
      // 입력 내용과 요청 ID를 그대로 두어 다시 보내도 한 건만 접수된다.
      setError(inquiryErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  if (receipt) {
    return (
      <div className="text-center">
        <DialogTitle className="text-[15px] font-semibold text-[#1c1d22]">
          문의가 접수됐어요
        </DialogTitle>
        <DialogDescription className="mt-2 text-[13px] text-[#5c5e68]">
          답변은 내 문의 내역에서 확인할 수 있어요.
        </DialogDescription>
        <p className="mt-5 rounded-md border border-[#ececea] bg-[#f6f6f4] px-4 py-3">
          <span className="block text-xs text-[#5c5e68]">접수번호</span>
          <span className="mt-1 block text-[15px] font-semibold tracking-wide text-navy">
            {receipt.inquiryNo}
          </span>
        </p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setReceipt(null);
              setRequestId(crypto.randomUUID());
              setContent("");
              setFiles([]);
              setAgreed(false);
              setType(posting ? "JOB_POSTING" : "");
            }}
            className="h-9 flex-1 rounded-md border border-[#d8d8d4] text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
          >
            새 문의 작성
          </button>
          <Link
            href={ROUTES.support("inquiry")}
            className="flex h-9 flex-1 items-center justify-center rounded-md bg-[#1c1d22] text-[13px] font-semibold text-white hover:bg-[#33353d]"
          >
            내 문의 내역
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <DialogTitle className="text-[15px] font-semibold text-[#1c1d22]">문의</DialogTitle>
      <DialogDescription className="sr-only">
        문의 유형과 내용을 입력하면 답변을 내 문의 내역에서 확인할 수 있어요.
      </DialogDescription>

      <Link
        href={ROUTES.comingSoon}
        className="my-4 flex items-center justify-between rounded-md border border-[#ececea] bg-[#f6f6f4] px-3 py-2 text-xs text-[#5c5e68]"
      >
        <span className="flex items-center gap-1">
          <Info aria-hidden className="size-4 text-[#8a8c95]" />
          <span className="text-[#1c1d22]">기업회원</span>이신가요?
        </span>
        <span className="mr-3 underline">비즈니스 문의하기</span>
      </Link>

      {posting && type === "JOB_POSTING" && (
        <p className="mb-4 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] text-[#5c5e68]">
          <span className="block text-xs text-[#8a8c95]">신고할 공고</span>
          <span className="mt-0.5 block font-medium text-[#1c1d22]">{posting.title}</span>
        </p>
      )}

      <Field label="유형" htmlFor="inquiry-type" required>
        <select
          id="inquiry-type"
          value={type}
          onChange={(event) => setType(event.target.value as InquiryType)}
          className={cn(
            "h-9 w-full rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]",
            type ? "text-[#1c1d22]" : "text-[#8a8c95]",
          )}
        >
          <option value="" disabled>
            문의 유형을 선택하세요
          </option>
          {INQUIRY_TYPES.map((item) => (
            <option key={item} value={item} className="text-[#1c1d22]">
              {INQUIRY_TYPE_LABEL[item]}
            </option>
          ))}
        </select>
      </Field>

      <Field label="내용" htmlFor="inquiry-content" required>
        <textarea
          id="inquiry-content"
          value={content}
          maxLength={5000}
          onChange={(event) => setContent(event.target.value)}
          className="h-36 w-full resize-none rounded-md border border-[#e2e2de] px-3 py-2 text-[13px] leading-6 text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
        />
      </Field>

      <Field label="이메일 (선택)" htmlFor="inquiry-email">
        <div className="flex h-9 items-center rounded-md border border-[#e2e2de] px-3 focus-within:border-[#1c1d22] hover:border-[#c9c9c4]">
          <input
            id="inquiry-email"
            type="email"
            value={email}
            maxLength={255}
            onChange={(event) => setEmailOverride(event.target.value)}
            placeholder="답변 등록 안내를 받을 이메일을 입력하세요."
            className="w-full text-[13px] text-[#1c1d22] placeholder:text-[#8a8c95] focus:outline-none"
          />
          {email && (
            <button type="button" aria-label="이메일 지우기" onClick={() => setEmailOverride("")}>
              <CircleX aria-hidden className="size-4 fill-[#ccc] text-white" />
            </button>
          )}
        </div>
        <p className="mt-1.5 text-xs text-[#8a8c95]">
          가입한 이메일을 미리 채워 두었어요. 답변이 등록되면 서비스 알림과 함께 이 이메일로 안내
          메일(답변 내용 제외)을 보내 드려요. 이메일을 지우면 안내 메일은 받지 않아요.
        </p>
      </Field>

      <div className="mb-4">
        <p className="mb-1.5 text-[13px] font-medium text-[#5c5e68]">파일첨부</p>
        <AttachmentPicker
          files={files}
          onChange={(next) => {
            setError("");
            setFiles(next);
          }}
          onError={setError}
          disabled={pending}
        />
        <p className="mt-1.5 text-xs text-[#8a8c95]">
          · PNG·JPEG·GIF·WebP 이미지만 {INQUIRY_ATTACHMENT.maxCount}개까지, 각 2MB 이하로 첨부할 수
          있어요.
        </p>
      </div>

      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-medium text-[#5c5e68] after:text-[#b0452f] after:content-['_*']">
            개인정보 수집 동의 및 이용안내
          </span>
          <button
            type="button"
            role="checkbox"
            aria-checked={agreed}
            onClick={() => setAgreed(!agreed)}
            className="flex items-center gap-2 text-[13px] text-[#1c1d22]"
          >
            <CircleCheck
              aria-hidden
              className={cn("size-5", agreed ? "fill-primary text-white" : "text-[#b5b6bb]")}
            />
            동의합니다
          </button>
        </div>
        <div className="h-[120px] overflow-y-auto rounded-md border border-[#ececea] px-3.5 py-2.5 text-xs leading-relaxed text-[#5c5e68]">
          <p className="mb-2 text-xs font-semibold text-[#1c1d22]">
            [필수] 개인정보 수집 및 이용에 관한 안내
          </p>
          <p>
            잡이스는 관련 법령을 준수하여 이용자의 개인정보를 보호합니다.
            <br />
            1. 수집 및 이용 목적: 회원 식별, 문의 유형에 따른 확인 및 답변
            <br />
            2. 수집하는 항목: 회원식별값, 문의 내용, 직접 선택한 첨부 이미지, 이메일 주소(입력한
            경우)
            <br />
            3. <strong>보유 및 이용 기간: 문의 처리가 끝난 날부터 30일 보관 후 삭제</strong>
            <br />
            답변은 내 문의 내역에서 확인하고, 이메일을 적으면 답변 등록 안내만 메일로 보내요.
            동의하지 않을 권리가 있으며, 동의하지 않으면 문의를 보낼 수 없어요.
          </p>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className="mt-5 h-9 w-full rounded-md bg-[#1c1d22] text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
      >
        {pending ? "보내는 중..." : "보내기"}
      </button>
    </form>
  );
}

function Field({
  label,
  htmlFor,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="mb-4">
      <label
        htmlFor={htmlFor}
        className={cn(
          "mb-1.5 block text-[13px] font-medium text-[#5c5e68]",
          required && "after:text-[#b0452f] after:content-['_*']",
        )}
      >
        {label}
      </label>
      {children}
    </div>
  );
}
