"use client";

import { useState, type ReactNode } from "react";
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
import { cn } from "@/lib/utils";

const INQUIRY_TYPES = [
  "서비스 이용",
  "자기소개서 작성·관리",
  "지원서 자동 입력",
  "채용공고",
  "계정·로그인",
  "오류 신고",
  "기타",
];

const MAX_ATTACHMENT_MB = 20;

type InquiryDialogProps = {
  /** 누르면 문의 창이 열리는 요소 (버튼·링크) */
  trigger?: ReactNode;
  /** 바깥에서 열고 닫을 때 (프로필 메뉴처럼 트리거가 먼저 사라지는 경우) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/** 문의 등록 창. 전송은 고객 문의 API 연동 시 붙인다. */
export function InquiryDialog({ trigger, open, onOpenChange }: InquiryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="max-h-[90vh] overflow-y-auto px-5 pt-10 pb-6 sm:max-w-[600px] md:px-8">
        <InquiryForm />
      </DialogContent>
    </Dialog>
  );
}

function InquiryForm() {
  const { user } = useAuth();
  const [type, setType] = useState("");
  const [content, setContent] = useState("");
  const [emailOverride, setEmailOverride] = useState<string | null>(null);
  const [attachmentMb, setAttachmentMb] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const email = emailOverride ?? user?.email ?? "";

  const canSubmit = Boolean(type && content.trim() && email.trim() && agreed);

  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <DialogTitle className="text-2xl font-bold text-[#222]">문의</DialogTitle>
      <DialogDescription className="sr-only">
        문의 유형과 내용을 입력하면 이메일로 답변을 보내드려요.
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

      <Field label="유형" htmlFor="inquiry-type" required>
        <select
          id="inquiry-type"
          value={type}
          onChange={(event) => setType(event.target.value)}
          className={cn(
            "h-12 w-full rounded border border-[#ddd] bg-white px-4",
            type ? "text-[#222]" : "text-[#999]",
          )}
        >
          <option value="" disabled>
            문의 유형을 선택하세요
          </option>
          {INQUIRY_TYPES.map((item) => (
            <option key={item} className="text-[#222]">
              {item}
            </option>
          ))}
        </select>
      </Field>

      <Field label="내용" htmlFor="inquiry-content" required>
        <textarea
          id="inquiry-content"
          value={content}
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
            onChange={(event) => setEmailOverride(event.target.value)}
            placeholder="답변 받을 이메일을 입력하세요."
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
            {attachmentMb}MB/{MAX_ATTACHMENT_MB}MB
          </span>
        </p>
        <label className="flex h-10 w-full cursor-pointer items-center justify-center rounded border border-primary/40 bg-accent text-sm font-medium text-primary hover:bg-primary/10">
          파일 업로드
          <input
            type="file"
            accept="image/*,video/*"
            multiple
            className="sr-only"
            onChange={(event) => {
              const bytes = Array.from(event.target.files ?? []).reduce(
                (sum, file) => sum + file.size,
                0,
              );
              setAttachmentMb(Math.round((bytes / 1024 / 1024) * 10) / 10);
            }}
          />
        </label>
        <p className="mt-3 text-sm text-[#777]">· 이미지, 영상 파일 형식만 첨부 가능합니다.</p>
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
            1. 수집 및 이용 목적: 회원/비회원 식별, 문의 유형에 따른 답변 및 응대
            <br />
            2. 수집하는 항목: (로그인 시) 회원식별값, 이메일 주소 (비로그인 시) 이메일 주소
            <br />
            3. <strong>보유 및 이용 기간: 문의 종료 이후 1년 간 보관</strong>
            <br />
            동의하지 않을 권리가 있으며, 동의하지 않으면 답변이 제한될 수 있습니다.
          </p>
        </div>
      </div>

      <button
        type="submit"
        disabled={!canSubmit}
        className="mt-8 h-12 w-full rounded bg-primary font-medium text-white disabled:bg-[#bbb]"
      >
        보내기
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
