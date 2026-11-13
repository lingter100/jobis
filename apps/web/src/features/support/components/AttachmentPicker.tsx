"use client";

import { useRef } from "react";
import { X } from "lucide-react";

import { INQUIRY_ATTACHMENT } from "@/features/support/inquiry-api";
import { cn } from "@/lib/utils";

type AttachmentPickerProps = {
  files: File[];
  onChange: (files: File[]) => void;
  /** 규칙에 어긋난 파일을 골랐을 때 안내 문구 */
  onError: (message: string) => void;
  disabled?: boolean;
  /** 버튼 크기. 문의 창은 넓게, 대화 입력란은 작게 쓴다 */
  compact?: boolean;
};

/**
 * 문의·추가 질문 공통 이미지 첨부 (ADR-0073). 형식·개수·크기를 먼저 확인하고, 서버가 파일 시그니처로 다시 검사한다.
 */
export function AttachmentPicker({
  files,
  onChange,
  onError,
  disabled,
  compact,
}: AttachmentPickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const full = files.length >= INQUIRY_ATTACHMENT.maxCount;

  const add = (selected: File[]) => {
    const next = [...files, ...selected];
    if (next.length > INQUIRY_ATTACHMENT.maxCount) {
      onError(`첨부는 ${INQUIRY_ATTACHMENT.maxCount}개까지 올릴 수 있어요.`);
      return;
    }
    const invalid = selected.find((file) => !INQUIRY_ATTACHMENT.accept.includes(file.type));
    if (invalid) {
      onError(`${invalid.name}: PNG·JPEG·GIF·WebP 이미지만 올릴 수 있어요.`);
      return;
    }
    const large = selected.find((file) => file.size > INQUIRY_ATTACHMENT.maxBytes);
    if (large) {
      onError(`${large.name}: 각 파일은 2MB 이하여야 해요. 크기를 줄여서 올려 주세요.`);
      return;
    }
    onChange(next);
  };

  return (
    <div>
      <label
        className={cn(
          "flex cursor-pointer items-center justify-center rounded-md border border-dashed border-[#d8d8d4] text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]",
          compact ? "h-9 w-fit px-3" : "h-9 w-full",
          (full || disabled) && "pointer-events-none opacity-50",
        )}
      >
        {compact ? "이미지 첨부" : "파일 업로드"} ({files.length}/{INQUIRY_ATTACHMENT.maxCount})
        <input
          ref={input}
          type="file"
          accept={INQUIRY_ATTACHMENT.accept.join(",")}
          multiple
          className="sr-only"
          disabled={full || disabled}
          onChange={(event) => {
            add(Array.from(event.target.files ?? []));
            // 같은 파일을 뺐다가 다시 고를 수 있게 비운다.
            if (input.current) input.current.value = "";
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${index}`}
              className="flex items-center justify-between rounded-md bg-[#f6f6f4] px-3 py-1.5 text-[13px] text-[#1c1d22]"
            >
              <span className="truncate">{file.name}</span>
              <button
                type="button"
                aria-label={`${file.name} 빼기`}
                disabled={disabled}
                onClick={() => onChange(files.filter((_, current) => current !== index))}
              >
                <X aria-hidden className="size-4 text-[#8a8c95]" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
