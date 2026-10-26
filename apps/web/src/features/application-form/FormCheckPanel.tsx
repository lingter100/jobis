"use client";

import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { formCheckMessage, readFormCheck, startFormCheck, type FormCheck } from "./api";

/** 공개 실제 양식 확인 결과. 기존 편집 중 문항·답변을 덮어쓰지 않는다. */
export type FormCheckHandle = { start: () => void };
export function FormCheckPanel({
  applicationUrl,
  purpose = "check",
  autoStart = false,
  ref,
}: {
  applicationUrl?: string;
  purpose?: FormCheck["purpose"];
  autoStart?: boolean;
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
  return (
    <section
      aria-label="실제 지원 문항 확인"
      className="my-3 rounded-md border border-primary/20 bg-white p-4 text-sm"
    >
      <h3 className="font-semibold">실제 지원 문항 확인</h3>
      {!applicationUrl && (
        <label className="mt-2 block">
          지원 페이지 주소
          <input
            type="url"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="https://job-boards.greenhouse.io/…/jobs/…"
            className="mt-1 w-full rounded border border-[#ddd] px-3 py-2"
          />
        </label>
      )}
      <p className="mt-1 text-xs text-[#777]">
        현재 Greenhouse 공개 지원 양식을 확인할 수 있습니다. 로그인·선택에 따라 문항이 추가될 수
        있습니다.
      </p>
      {auth.status !== "authenticated" && (
        <p className="mt-2">로그인 후 문항을 자동으로 확인할 수 있습니다.</p>
      )}
      <button
        type="button"
        disabled={busy || auth.status !== "authenticated" || !(applicationUrl || input.trim())}
        onClick={start}
        className="mt-2 rounded border border-primary/30 px-3 py-2 text-primary disabled:opacity-50"
      >
        {busy ? "문항 확인 중…" : "문항 확인"}
      </button>
      <div role="status" aria-live="polite" className="mt-2">
        {message}
        {visible?.status === "queued" && <p>문항 확인을 기다리고 있습니다.</p>}
        {visible?.status === "running" && <p>지원 페이지에서 문항을 확인하고 있습니다.</p>}
        {visible?.status === "failed" && <p>{formCheckMessage(visible.errorCode)}</p>}
        {visible?.status === "ready" && visible.observation && (
          <>
            <p>
              지원 양식을 확인해 저장했습니다. 서술형 문항 {questions.length}개 · 전체 항목{" "}
              {visible.observation.questions.length}개
            </p>
            <p className="text-xs text-[#777]">
              확인 시각: {new Date(visible.observation.observed_at).toLocaleString("ko-KR")}
            </p>
            {!visible.fresh && <p>확인한 지 시간이 지났습니다. 문항 확인을 다시 요청해 주세요.</p>}
            <ol className="mt-3 list-inside list-decimal space-y-3">
              {questions.map((q) => (
                <li key={q.question_ref}>
                  <span>{q.label}</span>
                  {q.required && <span className="ml-1 text-xs">(필수)</span>}
                  {q.description && <p className="mt-1 text-xs text-[#777]">{q.description}</p>}
                  <p className="text-xs text-[#777]">
                    {q.controls.every((c) => c.page_match === "matched")
                      ? "공개 양식에서 대조함"
                      : "지원 페이지에서 추가 확인 필요"}
                    {q.controls.length === 1 && q.controls[0].html_maxlength != null
                      ? ` · 입력 길이 제한 ${q.controls[0].html_maxlength}`
                      : " · 입력 길이 제한 미확인"}
                  </p>
                </li>
              ))}
            </ol>
            {!questions.length && (
              <p>
                공개 화면에서 서술형 문항을 확인하지 못했습니다. 지원서 전체에 문항이 없다는 뜻은
                아닙니다.
              </p>
            )}
            {purpose === "prepare_draft" && (
              <p className="mt-2">
                초안 작성 전 문항 확인 단계까지 완료했습니다. 자동 초안 생성은 아직 연결되지
                않았습니다.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
