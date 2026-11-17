"use client";

import { useEffect, useState } from "react";

import type { NeedsInputSummary } from "@/lib/desktop";

/**
 * 넣기를 누른 뒤 PC 앱이 답을 가져가지 못한 채 이 시간이 지나면 다시 묻는다.
 * 넣지 못했는지는 시간이 아니라 PC 앱이 알려 주는 시도 횟수(tried)로 판단한다. 판단 호출이 길어지면 답을 가져가기 전에
 * 30초가 지나, 아직 넣어 보지도 않은 칸을 넣지 못했다고 보여 주었다(2026-11-15).
 */
const RETRY_AFTER_MS = 180000;

/**
 * 다람쥐 말풍선 안에서 확인이 필요한 칸을 바로 채운다(2026-11-13 사용자 결정).
 * 한 번에 한 칸씩 보여 주고, 입력한 값은 PC 앱이 지원서 칸에 넣은 뒤 '사용자 입력'으로 표시하고 이어간다.
 * 선택 칸은 사이트 선택지 목록에서만 고른다.
 * 넣기를 누른 칸은 바로 숨겨 같은 칸을 거듭 넣지 않게 하고, 필수가 아닌 칸은 비워 둘 수 있다.
 */
export function PetNeedsInput({ needs }: { needs: NeedsInputSummary }) {
  const [index, setIndex] = useState(0);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // 넣기를 누른 시각(칸 키별)과 비워 두기로 한 칸.
  const [submitted, setSubmitted] = useState<Record<string, { at: number; tried: number }>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());

  // 넣은 칸이 기다리는 시간을 넘겼는지 보려고 몇 초마다 다시 그린다.
  useEffect(() => {
    if (!Object.keys(submitted).length) return;
    const timer = setInterval(() => setNow(Date.now()), 3000);
    return () => clearInterval(timer);
  }, [submitted]);

  // 넣기를 누른 뒤 PC 앱이 넣어 봤는데도 남은 칸(시도 횟수가 늘어남)이거나 너무 오래 가져가지 않은 칸.
  const failed = (item: NeedsInputSummary["items"][number]) => {
    const sent = submitted[item.fieldKey];
    return !!sent && ((item.tried ?? 0) > sent.tried || now - sent.at >= RETRY_AFTER_MS);
  };
  const retried = needs.items.filter(failed);
  const items = needs.items.filter(
    (item) => !skipped.includes(item.fieldKey) && (!submitted[item.fieldKey] || failed(item)),
  );
  const waiting = needs.items.some((item) => submitted[item.fieldKey] && !failed(item));

  if (!items.length) {
    if (!waiting) return null;
    return (
      <div className="pet-bubble pet-ask" role="status">
        <b>
          <i className="pet-dot" data-s="filling" />곧 넣을게요
        </b>
        {/* 답은 진행 중인 칸 작업이 끝난 뒤에 가져간다. 멈춘 것처럼 보이지 않게 기다리는 이유를 알린다(2026-11-17). */}
        <span>지금 채우던 칸을 마치는 대로 입력해 주신 값을 넣을게요. 잠시만 기다려 주세요</span>
      </div>
    );
  }
  const item = items[index % items.length];
  const again = retried.some((row) => row.fieldKey === item.fieldKey);

  const next = () => {
    setValue("");
    setIndex((current) => current + 1);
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
      setSubmitted((current) => ({
        ...current,
        [item.fieldKey]: { at: Date.now(), tried: item.tried ?? 0 },
      }));
      setValue("");
      setIndex(0);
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
        확인이 필요해요 {items.length > 1 ? `(${(index % items.length) + 1}/${items.length})` : ""}
      </b>
      <span className="pet-ask-field">
        {item.context && <em>{item.context}</em>}
        <strong>
          {item.label}
          {item.required ? " (필수)" : " (선택)"}
        </strong>
      </span>
      <span>
        {again
          ? "이 칸에 넣지 못했어요. 다시 알려 주세요"
          : item.reason === "ambiguous"
            ? "저장한 자료 중 어느 것을 넣을지 정하지 못했어요. 넣을 값을 알려 주세요"
            : "저장한 자료에 이 항목이 없어요. 넣을 값을 알려 주세요"}
      </span>
      {item.hint && <small className="pet-ask-hint">{item.hint}</small>}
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
          // 날짜 칸은 달력에서 고른다. 고른 값은 YYYY-MM-DD(달 고르기는 YYYY-MM)로 전달된다.
          type={item.inputType ?? "text"}
          min={item.inputType ? (item.inputType === "month" ? "1900-01" : "1900-01-01") : undefined}
          max={item.inputType ? (item.inputType === "month" ? "2100-12" : "2100-12-31") : undefined}
          placeholder={item.inputType ? undefined : (item.hint ?? item.label)}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      )}
      <div className="pet-ask-actions">
        {!item.required && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSkipped((current) => [...current, item.fieldKey]);
              setValue("");
              setIndex(0);
            }}
          >
            비워 두기
          </button>
        )}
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
