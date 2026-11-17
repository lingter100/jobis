"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { applicationProfileApi, type ProfileSection } from "./api";
import { ProfileSession } from "./profile-session";

const control =
  "w-full rounded-md border border-[#e2e2de] bg-white px-3 py-2 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]";
const button =
  "inline-flex h-8 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:opacity-40";

export function ApplicationProfileEditor() {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user) return null;
  return <OwnedEditor key={auth.user.id} ownerId={String(auth.user.id)} />;
}
function OwnedEditor({ ownerId }: { ownerId: string }) {
  const [session] = useState(() => new ProfileSession(ownerId, applicationProfileApi));
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [schema, setSchema] = useState<ProfileSection[]>([]);
  const [schemaError, setSchemaError] = useState("");
  const [schemaAttempt, setSchemaAttempt] = useState(0);
  useEffect(() => {
    session.activate();
    void session.load();
    return () => session.dispose();
  }, [session]);
  useEffect(() => {
    const controller = new AbortController();
    applicationProfileApi
      .schema(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setSchema(value);
          setSchemaError("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSchemaError("이력 입력 항목을 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [schemaAttempt]);
  useEffect(() => {
    if (!state.dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    // 같은 앱의 링크 이동도 입력 손실 전에 확인한다. 새 창으로 여는 링크는 이 화면이 남으므로 묻지 않는다.
    const guard = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || link.getAttribute("target") === "_blank") return;
      if (!window.confirm("저장하지 않은 내용이 있습니다. 페이지를 이동할까요?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guard, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guard, true);
    };
  }, [state.dirty]);
  // 평점은 글자로 받는다. 둘 다 숫자로 읽힐 때만 평점이 만점보다 큰지 본다.
  const gradeError = (() => {
    for (const row of state.rows) {
      for (const [gradeKey, scaleKey, label] of [
        ["gpa", "gpaScale", "평점"],
        ["majorGpa", "majorGpaScale", "전공 평점"],
      ] as const) {
        const grade = Number((row.values[gradeKey] ?? "").trim());
        const scale = Number((row.values[scaleKey] ?? "").trim());
        if (!row.values[gradeKey]?.trim() || !row.values[scaleKey]?.trim()) continue;
        if (Number.isFinite(grade) && Number.isFinite(scale) && grade > scale) {
          return `‘${row.title}’의 ${label}(${grade})이 만점(${scale})보다 큽니다. 값을 확인해 주세요.`;
        }
      }
    }
    return "";
  })();
  function move(index: number, direction: number) {
    const rows = [...state.rows],
      target = index + direction;
    if (target < 0 || target >= rows.length) return;
    [rows[index], rows[target]] = [rows[target], rows[index]];
    session.change(rows);
  }
  return (
    <section
      aria-label="지원용 이력"
      className="mt-5 w-full border-t border-[#f0f0ee] pt-5 text-[#1c1d22]"
    >
      <h2 className="text-[15px] font-semibold">지원용 이력</h2>
      <p className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
        학력·경력과 연락처를 저장해 지원서에 사용할 수 있어요. 모르는 항목은 비워 두세요. 저장만으로
        외부 사이트에 전달되지는 않습니다.
      </p>
      <div className="my-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={button}
          disabled={state.busy}
          onClick={() => void session.load()}
        >
          저장본 다시 확인
        </button>
        <button
          type="button"
          className="inline-flex h-8 items-center rounded-md bg-[#1c1d22] px-3.5 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
          disabled={!state.loaded || state.busy || !state.dirty || !!state.latest || !!gradeError}
          onClick={() => void session.save()}
        >
          지원 이력 저장
        </button>
        <span role="status" className="text-xs text-[#8a8c95]">
          {state.busy
            ? "확인 중…"
            : state.dirty
              ? "저장하지 않은 변경이 있습니다."
              : state.updatedAt
                ? "현재 이력이 저장되어 있습니다."
                : "아직 저장한 이력이 없습니다."}
        </span>
      </div>
      {(state.error || schemaError || gradeError) && (
        <p
          role="alert"
          className="mb-4 rounded-md bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
        >
          {state.error || schemaError || gradeError}
          {schemaError && (
            <button
              type="button"
              className="ml-2 font-semibold underline underline-offset-[3px]"
              onClick={() => setSchemaAttempt((v) => v + 1)}
            >
              항목 다시 불러오기
            </button>
          )}
        </p>
      )}
      {state.latest && (
        <div className="mb-4 rounded-md border border-[#ececea] bg-[#f6f6f4] p-3.5 text-[13px] leading-[1.6] text-[#5c5e68]">
          <p>
            작성 중인 이력은 그대로 두었습니다. 저장된 내용과 비교한 뒤 사용할 내용을 선택하세요.
          </p>
          <details className="my-3">
            <summary className="w-fit cursor-pointer hover:text-[#1c1d22]">
              저장된 내용 보기
            </summary>
            {state.latest.rows.map((row) => (
              <div key={row.id} className="mt-2 border-t border-[#e2e2de] py-2">
                <b className="font-semibold text-[#1c1d22]">{row.title}</b>
                {Object.entries(row.values).map(([key, value]) => (
                  <p key={key} className="whitespace-pre-wrap">
                    {schema.find((s) => s.kind === row.kind)?.fields.find((f) => f.key === key)
                      ?.label ?? key}
                    : {value || "미작성"}
                  </p>
                ))}
              </div>
            ))}
          </details>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => session.acceptLatest()}>
              작성 중인 변경 버리고 저장본 사용
            </button>
            <button type="button" className={button} onClick={() => session.keepDraftAfterReview()}>
              비교 완료, 현재 작성 내용으로 다시 저장 준비
            </button>
          </div>
        </div>
      )}
      <fieldset disabled={!state.loaded || state.busy || !schema.length}>
        <legend className="sr-only">지원용 이력 편집</legend>
        <div className="mb-4 flex flex-wrap gap-2">
          {schema.map((section) => (
            <button
              type="button"
              key={section.kind}
              className={button}
              disabled={
                state.rows.length >= 100 ||
                state.rows.filter((r) => r.kind === section.kind).length >= section.maxRows
              }
              onClick={() =>
                session.change([
                  ...state.rows,
                  {
                    id: crypto.randomUUID(),
                    kind: section.kind,
                    title: `${section.label} ${state.rows.filter((r) => r.kind === section.kind).length + 1}`,
                    values: {},
                  },
                ])
              }
            >
              {section.label} 추가
            </button>
          ))}
        </div>
        <div className="space-y-4">
          {state.rows.map((row, index) => {
            const section = schema.find((s) => s.kind === row.kind);
            return (
              <fieldset key={row.id} className="rounded-md border border-[#ececea] px-4 pt-2 pb-4">
                <legend className="px-1.5 text-[13px] font-semibold text-[#5c5e68]">
                  {section?.label} · {index + 1}
                </legend>
                <div className="mb-3 flex flex-wrap items-end gap-2">
                  <label className="min-w-52 flex-1 text-xs text-[#5c5e68]">
                    구분 이름
                    <input
                      aria-label={`이력 ${index + 1} 구분 이름`}
                      className={`${control} mt-1`}
                      value={row.title}
                      maxLength={120}
                      onChange={(event) =>
                        session.change(
                          state.rows.map((r) =>
                            r.id === row.id ? { ...r, title: event.target.value } : r,
                          ),
                        )
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className={button}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                    aria-label={`이력 ${index + 1} 위로`}
                  >
                    위로
                  </button>
                  <button
                    type="button"
                    className={button}
                    disabled={index === state.rows.length - 1}
                    onClick={() => move(index, 1)}
                    aria-label={`이력 ${index + 1} 아래로`}
                  >
                    아래로
                  </button>
                  <button
                    type="button"
                    className={button}
                    onClick={() => session.change(state.rows.filter((r) => r.id !== row.id))}
                    aria-label={`이력 ${index + 1} 삭제`}
                  >
                    삭제
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {section?.fields.map((field) => {
                    const props = {
                      "aria-label": `${row.title} ${field.label}`,
                      className: `${control} mt-1`,
                      value: row.values[field.key] ?? "",
                      maxLength: field.maxLength,
                      onChange: (
                        event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
                      ) =>
                        session.change(
                          state.rows.map((r) =>
                            r.id === row.id
                              ? { ...r, values: { ...r.values, [field.key]: event.target.value } }
                              : r,
                          ),
                        ),
                    };
                    return (
                      <label
                        key={field.key}
                        className={`text-xs text-[#5c5e68] ${field.type === "textarea" ? "sm:col-span-2" : ""}`}
                      >
                        {field.label}
                        {field.type === "textarea" ? (
                          <textarea {...props} rows={4} />
                        ) : (
                          <input {...props} type={field.type} />
                        )}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </div>
      </fieldset>
    </section>
  );
}
