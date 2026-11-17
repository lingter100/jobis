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
    completion?: Pick<GenericCompletion, "schemaVersion" | "coverage"> | null;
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

export const progressState = (job: ProgressJob) =>
  canRetryObservation(job)
    ? {
        label: "문항 확인 중단",
        ring: "warn" as const,
        note: "지원서 화면을 열지 못했습니다. 아직 문항 확인과 입력 승인을 진행하지 않았습니다. 문항 확인을 다시 시작해 주세요.",
      }
    : (PROGRESS_STATES[job.state] ?? {
        label: "상태 확인 필요",
        ring: "warn" as const,
        note: "최신 작업 상태를 확인해 주세요.",
      });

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
