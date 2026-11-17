import type { GenericCompletion } from "@/features/auto-apply/components/GenericCompletionSummary";
import type { RingKind } from "./status";

type Receipt = { fieldRef: string; action?: string; verified?: boolean };
export type ProgressJob = {
  id: string;
  ownerId: string;
  postingId: string;
  positionId: string;
  state: string;
  errorCode?: string | null;
  observationId?: string | null;
  approvalId?: string | null;
  result?: {
    latestResultAccepted?: boolean;
    receipts?: Receipt[];
    completion?:
      | (Pick<GenericCompletion, "schemaVersion" | "coverage"> &
          Partial<Pick<GenericCompletion, "missingRequired" | "blocked">>)
      | null;
  } | null;
  rounds?: { sequence: number; state: string; result?: { receipts?: Receipt[] } | null }[];
};

export const PROGRESS_STATES: Record<string, { label: string; ring: RingKind; note: string }> = {
  queued: { label: "PC 대기 중", ring: "run", note: "PC 앱이 작업을 받기를 기다리고 있습니다." },
  observing: {
    label: "문항 확인 중",
    ring: "run",
    note: "지원서의 문항과 입력 항목을 확인하고 있습니다.",
  },
  waiting_auth: {
    label: "로그인 필요",
    ring: "warn",
    note: "PC 앱이 연 채용 사이트에서 로그인을 기다리고 있습니다.",
  },
  awaiting_approval: {
    label: "입력 승인 대기",
    ring: "warn",
    note: "확인한 문항과 자료 연결의 승인을 기다리고 있습니다.",
  },
  input_queued: {
    label: "입력 대기 중",
    ring: "run",
    note: "승인한 자료의 입력을 준비하고 있습니다.",
  },
  applying: {
    label: "입력 중",
    ring: "run",
    note: "승인한 자료를 지원서에 입력하고 확인하고 있습니다.",
  },
  input_verified: {
    label: "입력 확인함",
    ring: "done",
    note: "선택한 항목의 입력을 확인했습니다. 저장·제출 결과는 채용 사이트에서 확인해 주세요.",
  },
  needs_review: {
    label: "확인 필요",
    ring: "warn",
    note: "입력을 멈췄습니다. 일부 입력된 항목과 남은 내용을 확인해 주세요.",
  },
  expired: {
    label: "기한 만료",
    ring: "warn",
    note: "작업 기한이 끝났습니다. 입력 내용과 연결 상태를 확인해 주세요.",
  },
  submitted: {
    label: "지원 완료 표시",
    ring: "done",
    note: "직접 제출했다고 표시한 지원입니다. 제출 결과는 채용 사이트에서 확인해 주세요.",
  },
  failed: {
    label: "작업 중단",
    ring: "warn",
    note: "작업을 이어가지 못했습니다. 입력 내용을 확인해 주세요.",
  },
};
/** 관찰·승인·입력 증거가 전혀 없는 양식 열기 실패만 새 읽기 작업으로 재시도한다. */
export const canRetryObservation = (job: ProgressJob) =>
  ["needs_review", "failed", "expired"].includes(job.state) &&
  job.errorCode === "PC_INPUT_FORM_NOT_READY" &&
  !job.observationId &&
  !job.approvalId &&
  !job.rounds?.length &&
  !job.result?.receipts?.length;

/** 작업 전체가 아닌 회차처럼 상태 값만 아는 경우의 표시. completion을 보지 않는다. */
export const progressStateOf = (state: string) =>
  PROGRESS_STATES[state] ?? {
    label: "상태 확인 필요",
    ring: "warn" as const,
    note: "최신 작업 상태를 확인해 주세요.",
  };

const MISSING_SHOWN = 10;

export type ProgressReview =
  | { kind: "submit_only" }
  | { kind: "remaining"; count: number; names: string[]; more: number }
  | { kind: "interrupted" };

/**
 * 일반 양식 작업은 성공해도 실패해도 needs_review로 끝나므로, 사용자가 할 일을 오류 코드와 completion으로 가른다.
 * 어느 쪽으로도 판단할 수 없으면 null(기존 "확인 필요").
 */
export function progressReview(
  job: Pick<ProgressJob, "state" | "errorCode" | "result">,
): ProgressReview | null {
  if (job.state !== "needs_review") return null;
  const code = job.errorCode ?? "";
  // 중간 실패는 completion이 남아 있어도 입력이 끝났다고 볼 수 없다.
  if (code.startsWith("PC_")) return { kind: "interrupted" };
  if (code && code !== "WEB_ACTION_READBACK_REQUIRED") return null;
  const result = job.result;
  // progressCoverage와 같은 기준: 최신 결과가 거부됐으면 completion을 믿지 않는다.
  if (
    result?.latestResultAccepted === false ||
    result?.completion?.schemaVersion !== "generic-completion.v1"
  )
    return null;
  const missing = result.completion.missingRequired;
  // 목록이 없는 응답을 "남은 칸 없음"으로 읽으면 제출을 잘못 권하게 된다.
  if (!Array.isArray(missing)) return null;
  // 필수 칸은 다 찼어도 첨부 연결이나 승인 값 불일치가 남아 있으면(blocked) 제출을 권하지 않는다.
  if (!missing.length) return result.completion.blocked === true ? null : { kind: "submit_only" };
  return {
    kind: "remaining",
    count: missing.length,
    names: missing
      .slice(0, MISSING_SHOWN)
      .map((item) => item.label?.replace(/[\s*]+$/, "").trim() || "이름 없는 항목"),
    more: Math.max(0, missing.length - MISSING_SHOWN),
  };
}

export function progressState(job: ProgressJob): { label: string; ring: RingKind; note: string } {
  if (canRetryObservation(job))
    return {
      label: "문항 확인 중단",
      ring: "warn",
      note: "지원서 화면을 열지 못했습니다. 아직 문항 확인과 입력 승인을 진행하지 않았습니다. 문항 확인을 다시 시작해 주세요.",
    };
  const review = progressReview(job);
  if (review?.kind === "submit_only")
    return {
      label: "입력 끝 · 제출만 남음",
      ring: "done",
      note: "채용 사이트에서 내용을 확인하고 직접 제출한 뒤 ‘지원 완료로 표시’를 눌러 주세요.",
    };
  if (review?.kind === "remaining")
    return {
      label: `입력 끝 · 남은 칸 ${review.count}개`,
      ring: "warn",
      note: "필수인데 비어 있는 칸이 있습니다. 채용 사이트에서 남은 칸을 직접 채워 주세요.",
    };
  if (review?.kind === "interrupted")
    return {
      label: "중단됨",
      ring: "warn",
      note: "작업이 중간에 멈췄습니다. 입력된 내용을 확인한 뒤 다시 시작해 주세요.",
    };
  return progressStateOf(job.state);
}

/** 실행 중인 작업 상태. 이 상태의 작업은 닫지 못하고 먼저 취소해야 한다(서버 InputJobService.ACTIVE와 같다). */
export const RUNNING_STATES = new Set([
  "queued",
  "observing",
  "waiting_auth",
  "awaiting_approval",
  "input_queued",
  "applying",
]);

/** 중앙 목록의 진행 작업 우선·생성 시각 역순을 보존한다. 기한을 생성 시각으로 간주하지 않는다. */
export function currentProgressJobs(jobs: ProgressJob[], ownerId: string) {
  const seen = new Set<string>();
  return jobs.filter((job) => {
    if (job.ownerId !== ownerId) return false;
    const key = JSON.stringify([job.postingId, job.positionId]);
    if (seen.has(key)) return false;
    seen.add(key);
    // 사용자가 닫은 지원(그만둠·지원 완료 표시)은 지원중 목록에서 뺀다.
    return job.state !== "cancelled" && job.state !== "submitted";
  });
}

export function progressCoverage(job: ProgressJob) {
  const result = job.result;
  if (
    result?.latestResultAccepted === false ||
    result?.completion?.schemaVersion !== "generic-completion.v1"
  )
    return null;
  const coverage = result.completion.coverage;
  return coverage?.schemaVersion === "generic-coverage.v1" ? coverage : null;
}

const FIELD_STATES: Record<string, { label: string; ring: RingKind }> = {
  confirmed: { label: "입력 확인", ring: "done" },
  unprocessed: { label: "대기", ring: "idle" },
  ambiguous: { label: "연결 확인 필요", ring: "warn" },
  unavailable: { label: "자료 없음", ring: "warn" },
  existing_unverified: { label: "기존 값 확인 필요", ring: "warn" },
  inactive: { label: "현재 조건 제외", ring: "idle" },
  user_filled: { label: "직접 입력", ring: "idle" },
};

function confirmedReceipts(receipts: Receipt[] = []) {
  return [
    ...new Map(
      receipts
        .filter(
          (r) =>
            r.verified === true && ["fill", "select", "check", "upload"].includes(r.action ?? ""),
        )
        .map((r) => [r.fieldRef, r]),
    ).values(),
  ];
}

export function progressSummary(job: ProgressJob) {
  const coverage = progressCoverage(job);
  return {
    confirmed: coverage?.confirmedFields ?? confirmedReceipts(job.result?.receipts).length,
    total: coverage && coverage.observedFields > 0 ? coverage.observedFields : null,
    fields:
      coverage?.items.map((item) => ({
        key: item.fieldKey,
        name: item.label || "이름 없는 항목",
        kind: item.kind === "file" ? "첨부파일" : "입력 항목",
        ...(FIELD_STATES[item.status] ?? { label: "확인 필요", ring: "warn" as const }),
      })) ??
      confirmedReceipts(job.result?.receipts).map((receipt, index) => ({
        key: receipt.fieldRef,
        name: `확인한 입력 항목 ${index + 1}`,
        kind: receipt.action === "upload" ? "첨부파일" : "입력 항목",
        label: "입력 확인",
        ring: "done" as const,
      })),
  };
}
