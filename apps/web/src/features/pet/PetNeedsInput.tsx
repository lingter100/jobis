"use client";

import { useState } from "react";

import type { NeedsInputSummary } from "@/lib/desktop";

/**
 * 다람쥐 말풍선 안에서 확인이 필요한 칸을 바로 채운다(2026-11-13 사용자 결정).
 * 한 번에 한 칸씩 보여 주고, 입력한 값은 PC 앱이 지원서 칸에 넣은 뒤 '사용자 입력'으로 표시하고 이어간다.
 * 선택 칸은 사이트 선택지 목록에서만 고른다.
 */
export function PetNeedsInput({ needs }: { needs: NeedsInputSummary }) {
  const [index, setIndex] = useState(0);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const items = needs.items;
  const item = items[Math.min(index, items.length - 1)];
  if (!item) return null;

  const next = () => {
    setValue("");
    setIndex((current) => (current + 1) % items.length);
  };
  const submit = async () => {
    const text = value.trim();
    if (!text || !window.jobisPet?.provideInput) return;
    setBusy(true);
    setNote("");
    try {
      await window.jobisPet.provideInput({
        jobId: needs.jobId,
        values: [{ fieldKey: item.fieldKey, text }],
      });
      setNote("넣었어요. 이어서 진행할게요");
      next();
    } catch {
      setNote("넣지 못했어요. 항목이 바뀌었을 수 있어요");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="pet-bubble pet-ask"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <b>
        <i className="pet-dot" data-s="check" />
        확인이 필요해요{" "}
        {items.length > 1 ? `(${Math.min(index, items.length - 1) + 1}/${items.length})` : ""}
      </b>
      <span>
        {item.label} 정보가 정확하지 않아요.{item.required ? " 필수 항목이에요." : ""} 넣을 값을
        알려 주세요
      </span>
      {item.kind === "select" && item.options.length ? (
        <select
          aria-label={item.label}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        >
          <option value="">선택하세요</option>
          {item.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <input
          aria-label={item.label}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      )}
      <div className="pet-ask-actions">
        {items.length > 1 && (
          <button type="button" onClick={next} disabled={busy}>
            다음 항목
          </button>
        )}
        <button type="submit" disabled={busy || !value.trim()}>
          넣기
        </button>
      </div>
      {note && <small role="status">{note}</small>}
    </form>
  );
}
