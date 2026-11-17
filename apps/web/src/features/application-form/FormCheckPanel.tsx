"use client";

import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { formCheckMessage, readFormCheck, startFormCheck, type FormCheck } from "./api";
import { PositionQuestionPanel } from "./FormWorkspace";
import { formatDateTime } from "@/lib/date";

/** 공개 실제 양식 확인 결과. 기존 편집 중 문항·답변을 덮어쓰지 않는다. */
export type FormCheckHandle = { start: () => void };
export type ConfirmedFormQuestion = {
  question: string;
  maxLength: number;
  requiresConfirmation?: boolean;
};
type FormCheckPanelProps = {
  postingId?: string;
  positionId?: string;
  applicationUrl?: string;
  purpose?: FormCheck["purpose"];
  autoStart?: boolean;
  onUseQuestion?: (question: ConfirmedFormQuestion) => void;
  ref?: Ref<FormCheckHandle>;
};
export function FormCheckPanel({ postingId, positionId, ref, ...props }: FormCheckPanelProps) {
  if (postingId && positionId)
    return (
      <PositionQuestionPanel
        postingId={postingId}
        positionId={positionId}
        onUseQuestion={props.onUseQuestion}
        ref={ref}
      />
    );
  return <PublicFormCheckPanel {...props} ref={ref} />;
}
function PublicFormCheckPanel({
  applicationUrl,
  purpose = "check",
  autoStart = false,
  onUseQuestion,
  ref,
}: {
  applicationUrl?: string;
  purpose?: FormCheck["purpose"];
  autoStart?: boolean;
  onUseQuestion?: (question: ConfirmedFormQuestion) => void;
  ref?: Ref<FormCheckHandle>;
}) {
  const auth = useAuth();
  const [input, setInput] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<FormCheck | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const url = applicationUrl || submitted;

  const start = () => {
    if (!(applicationUrl || input.trim())) {
      setMessage("확인할 지원 페이지 주소를 입력해 주세요.");
      return;
    }
    setSubmitted(input.trim());
    setAttempt((value) => value + 1);
  };
  useImperativeHandle(ref, () => ({ start }));

  useEffect(() => {
    if ((!autoStart && !attempt) || !url || auth.status !== "authenticated") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function run() {
      setBusy(true);
      setMessage("");
      setResult(null);
      try {
        let current = await startFormCheck(url, purpose, controller.signal);
        setResult(current);
        for (let i = 0; i < 300 && ["queued", "running"].includes(current.status); i++) {
          await new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 2000);
          });
          if (controller.signal.aborted) return;
          current = await readFormCheck(current.requestId, controller.signal);
          setResult(current);
        }
        if (["queued", "running"].includes(current.status))
          setMessage("아직 처리 중입니다. 다시 확인하면 같은 작업의 진행 상태를 조회합니다.");
      } catch (error) {
        if (!controller.signal.aborted)
          setMessage(error instanceof Error ? error.message : "문항 조회에 실패했습니다.");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void run();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, purpose, autoStart, attempt, auth.status, auth.user?.id]);

  const visible = auth.status === "authenticated" ? result : null;
  const questions = visible?.observation?.questions.filter((q) => q.kind === "long_text") || [];
  const otherFields =
    visible?.observation?.questions.filter((q) => !["long_text", "hidden"].includes(q.kind)) || [];
  const sourceUrl = visible?.observation?.application_url || applicationUrl || submitted;
  return (
    <section
      aria-label="실제 지원 문항 확인"
      className="my-3 rounded-md border border-[#ececea] bg-white p-4 text-[13px] text-[#1c1d22]"
    >
      <h3 className="text-[13px] font-semibold text-[#5c5e68]">실제 지원 문항 확인</h3>
      {!applicationUrl && (
        <label className="mt-2 block text-[#5c5e68]">
          지원 페이지 주소
          <input
            type="url"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="토스 채용 공고 또는 Greenhouse 지원 페이지 주소"
            className="mt-1 h-9 w-full rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] outline-none placeholder:text-[#8a8c95] hover:border-[#c9c9c4] focus:border-[#1c1d22]"
          />
        </label>
      )}
      <p className="mt-1.5 text-xs leading-5 text-[#8a8c95]">
        토스 기본 지원서와 Greenhouse 공개 양식을 자동 확인합니다. 로그인·직무 선택·답변에 따라
        추가되는 문항은 별도 확인이 필요합니다.
      </p>
      {auth.status !== "authenticated" && (
        <p className="mt-2 text-[#5c5e68]">로그인 후 문항을 자동으로 확인할 수 있습니다.</p>
      )}
      <button
        type="button"
        disabled={busy || auth.status !== "authenticated" || !(applicationUrl || input.trim())}
        onClick={start}
        className="mt-2 inline-flex h-9 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold hover:bg-[#f6f6f4] disabled:opacity-50"
      >
        {busy ? "문항 확인 중…" : "문항 확인"}
      </button>
      <div role="status" aria-live="polite" className="mt-2 leading-[1.6] text-[#5c5e68]">
        {message}
        {visible?.status === "queued" && <p>문항 확인을 기다리고 있습니다.</p>}
        {visible?.status === "running" && <p>지원 페이지에서 문항을 확인하고 있습니다.</p>}
        {visible?.status === "failed" && <p>{formCheckMessage(visible.errorCode)}</p>}
        {visible?.status === "ready" && visible.observation && (
          <>
            <p>
              공개 지원 양식을 확인해 저장했습니다. 서술형 입력 {questions.length}개 · 확인한 항목{" "}
              {visible.observation.questions.length}개
            </p>
            <p className="text-xs text-[#8a8c95]">
              확인 시각: {formatDateTime(visible.observation.observed_at)}
            </p>
            <p className="mt-1 text-xs leading-5 text-[#8a8c95]">
              처음 열린 공개 화면 기준입니다. 서술형 입력에는 링크·추가 안내용 입력란도 포함될 수
              있으며, 지원서 전체 문항 확인이나 초안 작성 준비 완료를 뜻하지 않습니다.
            </p>
            {!visible.fresh && <p>확인한 지 시간이 지났습니다. 문항 확인을 다시 요청해 주세요.</p>}
            <ol className="mt-3 list-inside list-decimal">
              {questions.map((q) => (
                <li key={q.question_ref} className="border-t border-[#f0f0ee] py-3 text-[#1c1d22]">
                  <span>{q.label}</span>
                  {q.required && <span className="ml-1 text-xs">(필수)</span>}
                  {q.description && <p className="mt-1 text-xs text-[#8a8c95]">{q.description}</p>}
                  <p className="mt-0.5 text-xs text-[#8a8c95]">
                    {q.controls.every((c) => c.page_match === "matched")
                      ? "공개 양식에서 대조함"
                      : "지원 페이지에서 추가 확인 필요"}
                    {q.controls.length === 1 && q.controls[0].html_maxlength != null
                      ? ` · HTML 입력 한도 ${q.controls[0].html_maxlength} (UTF-16 단위)`
                      : " · 입력 길이 제한 미확인"}
                  </p>
                  {onUseQuestion && (
                    <button
                      type="button"
                      onClick={() =>
                        onUseQuestion({
                          question: q.label,
                          maxLength:
                            q.controls.length === 1 ? (q.controls[0].html_maxlength ?? 0) : 0,
                        })
                      }
                      className="mt-1.5 inline-flex h-7 items-center rounded-md border border-[#d8d8d4] px-2.5 text-xs font-semibold hover:bg-[#f6f6f4]"
                    >
                      이 문항을 편집기에 사용
                    </button>
                  )}
                </li>
              ))}
            </ol>
            {!questions.length && (
              <p>
                공개 화면에서 서술형 문항을 확인하지 못했습니다. 지원서 전체에 문항이 없다는 뜻은
                아닙니다.
              </p>
            )}
            {!!otherFields.length && (
              <details className="mt-3">
                <summary className="w-fit cursor-pointer hover:text-[#1c1d22]">
                  첨부·선택·기본 입력 항목 {otherFields.length}개
                </summary>
                <ul className="mt-2 list-inside list-disc space-y-2">
                  {otherFields.map((q) => (
                    <li key={q.question_ref}>
                      {q.label}
                      {q.required ? " (필수)" : ""}
                      {q.description && <p className="text-xs text-[#8a8c95]">{q.description}</p>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {purpose === "prepare_draft" && (
              <p className="mt-2">
                이 결과를 확인한 뒤 초안 작성에 사용할 문항을 선택해야 합니다. 현재 이 확인 화면은
                작성 중인 문항이나 답변을 자동으로 변경하지 않습니다.
              </p>
            )}
          </>
        )}
      </div>
      {sourceUrl && /^https:\/\//.test(sourceUrl) && (
        <a
          href={sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-block font-semibold underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
        >
          실제 지원 페이지 열기
        </a>
      )}
    </section>
  );
}
