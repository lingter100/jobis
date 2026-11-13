"use client";

import { useEffect, useState, type ReactNode } from "react";

import { AI_API_URL } from "@/features/job-posting/api";
import styles from "./FormattedPosting.module.css";

type Value = { text: string; position: string | null; blockId: number; sourcePath?: string };
type FieldStatus = "known" | "not_stated" | "unknown" | "conflicting" | "not_applicable";
type Field = {
  key: string;
  label: string;
  status: FieldStatus;
  values: Value[];
  states?: { position: string | null; status: FieldStatus }[];
};
type Result = {
  inputType: "structured" | "html" | "image";
  fields: Field[];
  positions: string[];
  images: { id: string; url: string; width?: number; height?: number }[];
  analysis?: { status: "ok" | "pending" | "failed" };
  displaySource?: "team_analysis" | "structured_source" | "source_image";
};
type State = {
  status: "loading" | "pending" | "ready" | "error" | "unavailable";
  inputType?: Result["inputType"];
  result?: Result;
  message?: string;
};
const STATUS_LABELS: Record<FieldStatus, string> = {
  known: "확인 필요",
  not_stated: "분석 결과에 미기재",
  unknown: "확인 필요",
  conflicting: "조건 확인 필요",
  not_applicable: "해당 없음",
};
const TYPES = { structured: "구조화 공고", html: "항목별 공고", image: "이미지 공고" };
const RECRUITMENT = [
  ["occupation", "headcount"],
  ["career", "education"],
  ["employment", "location"],
  ["salary", "rank"],
  ["preferred"],
  ["duties"],
];
const WORKING = [
  ["workSchedule", "workHours"],
  ["insurance", "severance"],
  ["benefits"],
  ["subway"],
];

export function FormattedPosting({
  path,
  sourceUrl,
  title,
  fallback,
}: {
  path: string;
  sourceUrl: string;
  title: string;
  fallback?: ReactNode;
}) {
  // 공고가 바뀌면 이전 결과와 직무 선택 상태를 함께 버린다.
  return (
    <PostingTables key={path} path={path} sourceUrl={sourceUrl} title={title} fallback={fallback} />
  );
}

function PostingTables({
  path,
  sourceUrl,
  title,
  fallback,
}: {
  path: string;
  sourceUrl: string;
  title: string;
  fallback?: ReactNode;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [role, setRole] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function request(): Promise<State> {
      const response = await fetch(`${AI_API_URL}${path}`, { signal: controller.signal });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(
          typeof data?.detail === "string"
            ? data.detail
            : "저장된 분석 결과를 조회하지 못했습니다.",
        );
      }
      return response.json();
    }
    async function read() {
      try {
        const next = await request();
        if (controller.signal.aborted) return;
        setState(next);
      } catch (error) {
        if (!controller.signal.aborted)
          setState({
            status: "error",
            message:
              error instanceof Error ? error.message : "저장된 분석 결과를 불러오지 못했습니다.",
          });
      }
    }
    void read();
    return () => controller.abort();
  }, [path, attempt]);
  const result = state.result;
  // 표가 아직 없거나 조회에 실패해도 이미 저장된 원문은 즉시 읽을 수 있다.
  if (!result && fallback) return <>{fallback}</>;
  const inputType = result?.inputType ?? state.inputType;
  const imageOnly = inputType === "image";
  return (
    <div className={styles.posting} data-posting-format={inputType ?? "pending"}>
      <div className={styles.toolbar}>
        <span>{inputType ? TYPES[inputType] : "공고 상세"}</span>
        {sourceUrl && (
          <a href={sourceUrl} target="_blank" rel="noreferrer">
            원문 사이트 ↗
          </a>
        )}
      </div>
      {!result && (
        <div
          className={styles.notice}
          role={state.status === "error" || state.status === "unavailable" ? "alert" : "status"}
        >
          {state.message ??
            (state.status === "loading"
              ? "저장된 분석 결과를 불러오고 있습니다…"
              : "저장된 분석 결과가 아직 없습니다.")}
          {state.status !== "loading" && (
            <button
              onClick={() => {
                setState({ status: "loading" });
                setAttempt((value) => value + 1);
              }}
            >
              다시 조회
            </button>
          )}
        </div>
      )}
      {result && !imageOnly && (
        <>
          {result.positions.length > 1 && (
            <label className={styles.roles}>
              모집 직무
              <select value={role} onChange={(event) => setRole(event.target.value)}>
                <option value="">전체 직무</option>
                {result.positions.map((position) => (
                  <option key={position} value={position}>
                    {position}
                  </option>
                ))}
              </select>
            </label>
          )}
          <FieldTable title="모집요강" rows={RECRUITMENT} result={result} role={role} />
          <FieldTable title="근무조건" rows={WORKING} result={result} role={role} />
        </>
      )}
      {imageOnly &&
        result?.images.map((asset) => <OriginalImage key={asset.id} asset={asset} title={title} />)}
    </div>
  );
}

function FieldTable({
  title,
  rows,
  result,
  role,
}: {
  title: string;
  rows: string[][];
  result: Result;
  role: string;
}) {
  return (
    <section className={styles.section}>
      <h3>{title}</h3>
      <table className={styles.table}>
        <caption className="sr-only">{title} 항목별 정보</caption>
        <colgroup>
          <col style={{ width: "19%" }} />
          <col style={{ width: "31%" }} />
          <col style={{ width: "19%" }} />
          <col style={{ width: "31%" }} />
        </colgroup>
        <tbody>
          {rows.map((keys) => (
            <tr key={keys.join("-")}>
              {keys.map((key) => {
                const field = result.fields.find((item) => item.key === key);
                const values =
                  field?.values.filter(
                    (value) => !role || !value.position || value.position === role,
                  ) ?? [];
                const scopes = role ? [role] : result.positions.length ? result.positions : [null];
                // 값이 일부 있어도 같은 직무의 미확인·충돌 상태를 숨기지 않는다.
                const unresolved = scopes
                  .map((position) => ({
                    position,
                    hasValue: values.some(
                      (value) => !value.position || value.position === position,
                    ),
                    status:
                      field?.states?.find((item) => item.position === position)?.status ??
                      field?.status ??
                      "unknown",
                  }))
                  .filter(
                    ({ hasValue, status }) =>
                      !hasValue || status === "conflicting" || status === "unknown",
                  );
                return (
                  <FieldCells
                    key={key}
                    label={field?.label ?? key}
                    values={values}
                    unresolved={unresolved}
                    wide={keys.length === 1}
                    showRole={!role && result.positions.length > 1}
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function FieldCells({
  label,
  values,
  unresolved,
  wide,
  showRole,
}: {
  label: string;
  values: Value[];
  unresolved: { position: string | null; status: FieldStatus }[];
  wide: boolean;
  showRole: boolean;
}) {
  return (
    <>
      <th scope="row">{label}</th>
      <td colSpan={wide ? 3 : 1}>
        {values.map((value, index) => (
          <div
            key={`${value.blockId}-${index}`}
            title={
              value.sourcePath ? `원본 필드: ${value.sourcePath}` : `원문 문단 ${value.blockId}`
            }
          >
            {showRole && value.position && <small>{value.position}</small>}
            {value.text}
          </div>
        ))}
        {unresolved.map(({ position, status }) => (
          <div className={styles.unknown} key={position ?? "common"}>
            {showRole && position && <small>{position}</small>}
            {STATUS_LABELS[status]}
          </div>
        ))}
      </td>
    </>
  );
}

function OriginalImage({ asset, title }: { asset: Result["images"][number]; title: string }) {
  const [failed, setFailed] = useState(false);
  const url = /^https?:\/\//i.test(asset.url) ? asset.url : `${AI_API_URL}${asset.url}`;
  if (failed)
    return (
      <p role="alert" className={styles.notice}>
        이미지를 표시하지 못했습니다. 원문 사이트에서 확인해 주세요.
      </p>
    );
  return (
    <a
      className={styles.image}
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={`${title} 원본 이미지 열기`}
    >
      {/* 저장된 원본 이미지의 비율과 해상도를 유지한다. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={`${title} 공고 원문`}
        width={asset.width}
        height={asset.height}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </a>
  );
}
