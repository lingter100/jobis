"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CircleCheck, CircleX, Info, X } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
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
      <DialogContent className="max-h-[90vh] overflow-y-auto px-5 pt-10 pb-6 sm:max-w-[600px] md:px-8">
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
      <DialogTitle className="text-2xl font-bold text-[#222]">문의</DialogTitle>
      <DialogDescription className="mt-4 text-[#555]">
        {status === "loading"
          ? "로그인 상태를 확인하고 있어요."
          : "문의는 로그인한 회원만 보낼 수 있어요. 답변도 로그인 후 내 문의 내역에서 확인해요."}
      </DialogDescription>
      {status !== "loading" && (
        <Link
          href={ROUTES.auth}
          className="mt-8 flex h-12 w-full items-center justify-center rounded bg-primary font-medium text-white"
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
  const fileInput = useRef<HTMLInputElement>(null);
  const email = emailOverride ?? user?.email ?? "";

  const canSubmit = Boolean(type && content.trim() && email.trim() && agreed && !pending);

  const addFiles = (selected: File[]) => {
    setError("");
    const next = [...files, ...selected];
    if (next.length > INQUIRY_ATTACHMENT.maxCount) {
      setError(`첨부는 ${INQUIRY_ATTACHMENT.maxCount}개까지 올릴 수 있어요.`);
      return;
    }
    const invalid = selected.find((file) => !INQUIRY_ATTACHMENT.accept.includes(file.type));
    if (invalid) {
      setError(`${invalid.name}: PNG·JPEG·GIF·WebP 이미지만 올릴 수 있어요.`);
      return;
    }
    const large = selected.find((file) => file.size > INQUIRY_ATTACHMENT.maxBytes);
    if (large) {
      setError(`${large.name}: 각 파일은 5MB 이하여야 해요.`);
      return;
    }
    setFiles(next);
  };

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
          replyEmail: email,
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
        <DialogTitle className="text-2xl font-bold text-[#222]">문의가 접수됐어요</DialogTitle>
        <DialogDescription className="mt-3 text-[#555]">
          답변은 내 문의 내역에서 확인할 수 있어요.
        </DialogDescription>
        <p className="mt-6 rounded bg-accent px-4 py-4">
          <span className="block text-sm text-[#777]">접수번호</span>
          <span className="mt-1 block text-xl font-bold tracking-wide text-navy">
            {receipt.inquiryNo}
          </span>
        </p>
        <div className="mt-8 flex gap-3">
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
            className="h-12 flex-1 rounded border border-[#ddd] font-medium text-[#333]"
          >
            새 문의 작성
          </button>
          <Link
            href={ROUTES.myInquiries}
            className="flex h-12 flex-1 items-center justify-center rounded bg-primary font-medium text-white"
          >
            내 문의 내역
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <DialogTitle className="text-2xl font-bold text-[#222]">문의</DialogTitle>
      <DialogDescription className="sr-only">
        문의 유형과 내용을 입력하면 답변을 내 문의 내역에서 확인할 수 있어요.
      </DialogDescription>

      <Link
        href={ROUTES.comingSoon}
        className="my-6 flex items-center justify-between rounded bg-accent px-3 py-2 text-xs text-[#555]"
      >
        <span className="flex items-center gap-1">
          <Info aria-hidden className="size-4 text-primary" />
          <span className="text-[#222]">기업회원</span>이신가요?
        </span>
        <span className="mr-3 underline">비즈니스 문의하기</span>
      </Link>

      {posting && type === "JOB_POSTING" && (
        <p className="mb-6 rounded border border-[#eee] bg-[#fafafa] px-4 py-3 text-sm text-[#555]">
          <span className="block text-xs text-[#888]">신고할 공고</span>
          <span className="mt-0.5 block font-medium text-[#222]">{posting.title}</span>
        </p>
      )}

      <Field label="유형" htmlFor="inquiry-type" required>
        <select
          id="inquiry-type"
          value={type}
          onChange={(event) => setType(event.target.value as InquiryType)}
          className={cn(
            "h-12 w-full rounded border border-[#ddd] bg-white px-4",
            type ? "text-[#222]" : "text-[#999]",
          )}
        >
          <option value="" disabled>
            문의 유형을 선택하세요
          </option>
          {INQUIRY_TYPES.map((item) => (
            <option key={item} value={item} className="text-[#222]">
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
          className="h-40 w-full resize-none rounded border border-[#ddd] px-4 py-3 text-[#222] focus:border-navy focus:outline-none"
        />
      </Field>

      <Field label="이메일" htmlFor="inquiry-email" required>
        <div className="flex h-12 items-center rounded border border-[#ddd] px-4 focus-within:border-navy">
          <input
            id="inquiry-email"
            type="email"
            value={email}
            maxLength={255}
            onChange={(event) => setEmailOverride(event.target.value)}
            placeholder="연락받을 이메일을 입력하세요."
            className="w-full text-[#222] placeholder:text-[#999] focus:outline-none"
          />
          {email && (
            <button type="button" aria-label="이메일 지우기" onClick={() => setEmailOverride("")}>
              <CircleX aria-hidden className="size-4 fill-[#ccc] text-white" />
            </button>
          )}
        </div>
      </Field>

      <div className="mb-6">
        <p className="mb-2.5 flex items-center gap-2">
          <span className="font-medium text-[#333]">파일첨부</span>
          <span className="text-sm text-[#777]">
            {files.length}/{INQUIRY_ATTACHMENT.maxCount}개
          </span>
        </p>
        <label
          className={cn(
            "flex h-10 w-full cursor-pointer items-center justify-center rounded border border-primary/40 bg-accent text-sm font-medium text-primary hover:bg-primary/10",
            files.length >= INQUIRY_ATTACHMENT.maxCount && "pointer-events-none opacity-50",
          )}
        >
          파일 업로드
          <input
            ref={fileInput}
            type="file"
            accept={INQUIRY_ATTACHMENT.accept.join(",")}
            multiple
            className="sr-only"
            disabled={files.length >= INQUIRY_ATTACHMENT.maxCount}
            onChange={(event) => {
              addFiles(Array.from(event.target.files ?? []));
              // 같은 파일을 지웠다가 다시 고를 수 있게 비운다.
              if (fileInput.current) fileInput.current.value = "";
            }}
          />
        </label>
        {files.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${index}`}
                className="flex items-center justify-between rounded bg-[#fafafa] px-3 py-2 text-sm text-[#333]"
              >
                <span className="truncate">{file.name}</span>
                <button
                  type="button"
                  aria-label={`${file.name} 빼기`}
                  onClick={() => setFiles(files.filter((_, current) => current !== index))}
                >
                  <X aria-hidden className="size-4 text-[#999]" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm text-[#777]">
          · PNG·JPEG·GIF·WebP 이미지만 {INQUIRY_ATTACHMENT.maxCount}개까지, 각 5MB 이하로 첨부할 수
          있어요.
        </p>
      </div>

      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-[#333] after:text-[#e5484d] after:content-['_*']">
            개인정보 수집 동의 및 이용안내
          </span>
          <button
            type="button"
            role="checkbox"
            aria-checked={agreed}
            onClick={() => setAgreed(!agreed)}
            className="flex items-center gap-2 text-sm text-[#333]"
          >
            <CircleCheck
              aria-hidden
              className={cn("size-5", agreed ? "fill-primary text-white" : "text-[#bbb]")}
            />
            동의합니다
          </button>
        </div>
        <div className="h-[120px] overflow-y-auto rounded border border-[#ddd] px-4 py-3 text-sm leading-relaxed text-[#555]">
          <p className="mb-3 text-base font-bold text-[#222]">
            [필수] 개인정보 수집 및 이용에 관한 안내
          </p>
          <p>
            잡이스는 관련 법령을 준수하여 이용자의 개인정보를 보호합니다.
            <br />
            1. 수집 및 이용 목적: 회원 식별, 문의 유형에 따른 확인 및 답변
            <br />
            2. 수집하는 항목: 회원식별값, 이메일 주소, 문의 내용, 직접 선택한 첨부 이미지
            <br />
            3. <strong>보유 및 이용 기간: 문의 처리가 끝난 날부터 30일 보관 후 삭제</strong>
            <br />
            답변은 이메일로 보내지 않고 내 문의 내역에서 확인할 수 있어요. 동의하지 않을 권리가
            있으며, 동의하지 않으면 문의를 보낼 수 없어요.
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-6 rounded bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className="mt-8 h-12 w-full rounded bg-primary font-medium text-white disabled:bg-[#bbb]"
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
    <div className="mb-6">
      <label
        htmlFor={htmlFor}
        className={cn(
          "mb-2 block font-medium text-[#333]",
          required && "after:text-[#e5484d] after:content-['_*']",
        )}
      >
        {label}
      </label>
      {children}
    </div>
  );
}
