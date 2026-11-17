"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { PRIVACY_CONSENT, TERMS_OF_SERVICE } from "@/features/auth/terms";

/** 동의 체크 옆의 "전문 보기". 체크 표시를 바꾸지 않도록 label 밖에 둔다. */
export function TermsDialog({ kind }: { kind: "terms" | "privacy" }) {
  const document = kind === "terms" ? TERMS_OF_SERVICE : PRIVACY_CONSENT;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`${document.title} 전문 보기`}
          className="shrink-0 text-xs text-[#5c5e68] underline underline-offset-2 hover:text-[#1c1d22]"
        >
          전문 보기
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto px-5 pt-6 pb-5 sm:max-w-[560px] md:px-6">
        <DialogTitle className="text-[15px] font-semibold">{document.title}</DialogTitle>
        <DialogDescription className="sr-only">{document.title} 전문입니다.</DialogDescription>
        <div className="mt-3 space-y-4 text-[13px] leading-6 text-[#1c1d22]">
          {document.sections.map((section) => (
            <section key={section.heading}>
              <h3 className="font-semibold">{section.heading}</h3>
              <p className="mt-0.5 text-[#5c5e68]">{section.body}</p>
            </section>
          ))}
          <p className="border-t border-[#ececea] pt-3 text-xs text-[#8a8c95]">{document.footer}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
