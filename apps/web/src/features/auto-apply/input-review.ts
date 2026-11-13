import type { MaterialCategory } from "@/features/career-profile/types";

export type MaterialSelection = {
  expectedOwnerId: string;
  postingId: string;
  positionId: string;
  answers: { documentId: string; itemId: string; revision: number }[];
  files: { materialId: string; fileId: string; revision: number }[];
  profile?: { rowId: string; fieldKey: string; revision: number }[];
};
export type InputTargetSummary = { company: string; posting: string; position: string };
export const SOURCE_ALLOCATION_POLICY = {
  version: "source-record-allocation.v1",
  defaultOrder: "approved_display_order",
  constraintsFirst: true,
} as const;
export type ActionProgram = {
  id: string;
  ownerId: string;
  deviceId: string;
  jobId: string;
  origin: string;
  expiresAt: string;
  materialScopeHash: string;
  allowedActions: string[];
  maxSteps: number;
  inputAuthorized: boolean;
  submissionAuthorized: false;
  state?: "active" | "needs_review" | "revoked" | "expired";
  persisted?: false;
  canRecheck?: boolean;
  recheck?: ActionRecheck | null;
  recheckHistory?: ActionRecheck[];
  sourceAllocationContract?: "source-record-allocation.v1";
  sourceAllocationPolicy?: typeof SOURCE_ALLOCATION_POLICY;
  protocolRecoverySourceJobId?: string | null;
};
export type ActionRecheck = {
  id: string;
  jobId: string;
  state: "queued" | "running" | "readback_verified" | "needs_review" | "expired" | "cancelled";
  readOnly: true;
  result: { fieldsTotal: number; fieldsVerified: number; wholeFormComplete: false; writeAttempted: false; submissionAuthorized: false;
    readback?: ActionReadback | null } | null;
};
export type ActionReadback = {
  schemaVersion: "generic-readback.v1";
  status: "verified" | "partial" | "needs_review";
  freshContext: true;
  writeRequests: 0;
  fields: { status: "exact_match" | "missing" | "ambiguous" | "mismatch" }[];
  files: { status: "bytes_match" | "display_match" | "missing" | "ambiguous" | "mismatch"; verificationLevel: "bytes" | "display" | "none" }[];
};

export type ActionExecutionReceipt = {
  fieldRef: string;
  action?: string;
  materialRef?: string | null;
  verified?: boolean;
  saveRequested?: boolean;
  network?: { writeRequests: number; requestMethods: string[] };
  protocolPreservation?: { adapter: string; originalPreserved: boolean; wholeFormComplete: false;
    principalSha256: string; beforeFormSha256: string; afterFormSha256: string } | null;
};

/** 저장 요청 증거와 새 연결 대조를 함께 읽는다. 첨부 표시는 바이트 검증으로 승격하지 않는다. */
export function savedActionReadback(result?: {
  receipts?: ActionExecutionReceipt[];
  readback?: ActionReadback | null;
  latestResultAccepted?: boolean;
  unconfirmedActions?: unknown[];
} | null) {
  const readback = result?.readback;
  if (!result || result.latestResultAccepted === false || result.unconfirmedActions?.length ||
    !readback || readback.schemaVersion !== "generic-readback.v1" ||
    !["verified", "partial"].includes(readback.status) || readback.freshContext !== true || readback.writeRequests !== 0 ||
    readback.fields.length + readback.files.length === 0 ||
    readback.fields.some((field) => field.status !== "exact_match") ||
    readback.files.some((file) => !(file.status === "bytes_match" && file.verificationLevel === "bytes") &&
      !(file.status === "display_match" && file.verificationLevel === "display"))) return null;
  const saves = result.receipts?.filter((receipt) => receipt.saveRequested === true) ?? [];
  if (saves.length !== 1 || saves[0].verified !== true || saves[0].network?.writeRequests !== 1 ||
    !Array.isArray(saves[0].network.requestMethods) ||
    saves[0].network.requestMethods.length !== 1) return null;
  const method = saves[0].network.requestMethods[0], preservation = saves[0].protocolPreservation;
  const checkedMrsPut = method === "PUT" && preservation?.adapter === "mrs-step.v1" &&
    preservation.originalPreserved === true && preservation.wholeFormComplete === false &&
    /^[a-f0-9]{64}$/.test(preservation.principalSha256) && /^[a-f0-9]{64}$/.test(preservation.beforeFormSha256) &&
    preservation.beforeFormSha256 === preservation.afterFormSha256;
  if (method !== "POST" && !checkedMrsPut) return null;
  return {
    fields: readback.fields.length,
    files: readback.files.length,
    byteVerifiedFiles: readback.files.filter((file) => file.status === "bytes_match").length,
    displayOnlyFiles: readback.files.filter((file) => file.status === "display_match").length,
  };
}

/** 별도 읽기 확인이 수락된 경우만 이전 실행 당시의 표시보다 우선한다. */
export function verifiedActionRecheck(recheck?: ActionRecheck | null) {
  const result = recheck?.result;
  if (recheck?.state !== "readback_verified" || recheck.readOnly !== true || !result ||
    result.writeAttempted !== false || result.submissionAuthorized !== false || result.wholeFormComplete !== false ||
    !Number.isSafeInteger(result.fieldsTotal) || result.fieldsTotal <= 0 || result.fieldsVerified !== result.fieldsTotal) return null;
  const readback = result.readback;
  if (readback && (readback.schemaVersion !== "generic-readback.v1" || readback.status !== "verified" ||
    readback.freshContext !== true || readback.writeRequests !== 0 ||
    readback.fields.length + readback.files.length !== result.fieldsTotal ||
    readback.fields.some((field) => field.status !== "exact_match") ||
    readback.files.some((file) => file.status !== "bytes_match" || file.verificationLevel !== "bytes"))) return null;
  return result;
}
export type ActionProgramRequest = {
  jobId: string;
  body: {
    id: string;
    deviceId: string;
    expectedOwnerId: string;
    selection: MaterialSelection;
    previewHash: string;
    maxSteps: number;
    sourceAllocationPolicy?: typeof SOURCE_ALLOCATION_POLICY;
    protocolRecoverySourceJobId?: string;
  };
};

/** 승인 응답은 해당 계정·PC·작업에 한정한다. 동작 종료를 저장 증거로 해석하지 않는다. */
export function checkedActionProgram(program: ActionProgram, request: ActionProgramRequest) {
  if (
    program.id !== request.body.id || program.jobId !== request.jobId ||
    program.ownerId !== request.body.expectedOwnerId || program.deviceId !== request.body.deviceId ||
    program.submissionAuthorized !== false || program.maxSteps !== request.body.maxSteps ||
    (program.protocolRecoverySourceJobId ?? null) !== (request.body.protocolRecoverySourceJobId ?? null) ||
    (request.body.sourceAllocationPolicy && (program.sourceAllocationContract !== SOURCE_ALLOCATION_POLICY.version ||
      program.sourceAllocationPolicy?.version !== request.body.sourceAllocationPolicy.version ||
      program.sourceAllocationPolicy?.defaultOrder !== request.body.sourceAllocationPolicy.defaultOrder ||
      program.sourceAllocationPolicy?.constraintsFirst !== true)) ||
    !Array.isArray(program.allowedActions) ||
    program.allowedActions.some((action) => !["click", "fill", "select", "check", "upload", "done", "needs_user_input"].includes(action))
  ) throw new Error("승인한 작업 범위와 서버 응답이 다릅니다. 새 작업을 만들지 않고 상태를 확인해 주세요.");
  return program;
}

export function actionProgramStatus(state: string, program?: ActionProgram) {
  if (verifiedActionRecheck(program?.recheck)) return "기존 입력 자료를 새 연결에서 읽어 원문과 모두 일치함을 확인했습니다. 전체 양식 완성·최종 제출을 뜻하지 않습니다.";
  if (program?.recheck?.state === "queued") return "PC의 읽기 전용 재조회를 기다립니다. 기존 입력·첨부·저장은 반복하지 않습니다.";
  if (program?.recheck?.state === "running") return "PC가 새 연결에서 기존 입력을 읽어 확인하고 있습니다. 새 입력·저장은 하지 않습니다.";
  if (program?.recheck?.state === "needs_review") return "재조회에서 일부 항목을 확인하지 못했습니다. 기존 입력은 그대로 보존했으며 첨부 표시만으로 성공 처리하지 않습니다.";
  if (program?.state === "revoked") return "자동 입력 승인을 철회했습니다. 이미 입력된 내용은 남아 있을 수 있으며 저장 여부는 미확인입니다.";
  if (program?.state === "expired") return "자동 입력 승인 기한이 끝났습니다. 기존 입력을 반복하지 않고 상태를 확인해 주세요.";
  if (program?.state === "needs_review" || ["input_verified", "needs_review"].includes(state))
    return "자동 작업이 멈췄습니다. 입력 기록과 실제 지원서를 확인해야 하며 임시저장·재조회 완료는 아직 확인되지 않았습니다.";
  if (state === "waiting_auth") return "PC 앱이 연 채용 사이트 창에서 로그인해 주세요. 로그인 후 승인한 작업을 이어갑니다.";
  if (state === "queued") return "승인한 PC가 작업을 받기를 기다리고 있습니다. 앱이 켜져 있어야 합니다.";
  if (["observing", "awaiting_approval", "input_queued", "applying"].includes(state))
    return "PC가 현재 양식과 승인 자료를 비교하며 입력하고 있습니다. 저장 완료는 아직 확인되지 않았습니다.";
  return "자동 작업 상태를 확인해 주세요. 입력·저장 완료로 확인된 상태가 아닙니다.";
}
export type SelectedMaterial =
  | {
      materialRef: string;
      kind: "profile";
      label: string;
      text: string;
      sha256: string;
    }
  | {
      materialRef: string;
      kind: "answer";
      question: string;
      text: string;
      sha256: string;
    }
  | {
      materialRef: string;
      kind: "file";
      purpose: MaterialCategory;
      title: string;
      file: { name: string; mimeType: string; sizeBytes: number; sha256: string };
    };
export type InputField = {
  ref: string;
  kind: "TEXT" | "FILE" | "SELECT" | "RADIO";
  label: string;
  required: boolean;
  maxLength: number | null;
  lengthUnit: "UTF16" | "CODE_POINT" | "UTF8_BYTE" | null;
  filePurpose: MaterialCategory | null;
  accept: string[];
  maxBytes: number | null;
  options?: { ref: string; label: string; disabled: boolean }[];
};
export type InputObservation = {
  id: string;
  ownerId: string;
  deviceId: string;
  observationHash: string;
  expiresAt: string;
  coverage: "visible_text_and_file_fields" | "visible_supported_fields.v2";
  observation: {
    postingId: string;
    positionId: string;
    pageUrl: string;
    fields: InputField[];
    controls?: { ref: string; action: "NEXT" | "ADD_ROW"; label: string }[];
  };
};
export type InputApproval = {
  id: string;
  deviceId: string;
  state: "active" | "revoked" | "expired";
  expiresAt: string;
  approval: {
    previewHash: string;
    observationId: string;
    selection: MaterialSelection;
    bindings: { fieldRef: string; materialRef: string }[];
    navigationRef?: string | null;
  };
};

export type MaterialSuggestions = {
  observationId: string;
  observationHash: string;
  previewHash: string;
  modelRef: string;
  inputAuthorized: false;
  submissionAuthorized: false;
  suggestions: { fieldRef: string; materialRef: string | null; reason: string }[];
};

/** 제안은 알려진 현재 칸/자료에만 적용한다. 확정 권한이나 원문을 모델 응답에서 받지 않는다. */
export function checkedSuggestions(
  result: MaterialSuggestions,
  observation: InputObservation,
  previewHash: string,
  requested: string[],
  materials: SelectedMaterial[],
) {
  if (
    result.observationId !== observation.id ||
    result.observationHash !== observation.observationHash ||
    result.previewHash !== previewHash ||
    result.inputAuthorized !== false ||
    result.submissionAuthorized !== false ||
    !Array.isArray(result.suggestions) ||
    result.suggestions.length !== requested.length ||
    new Set(result.suggestions.map((row) => row.fieldRef)).size !== requested.length
  )
    throw new Error("자료나 양식이 바뀌었습니다. 다시 확인해 주세요.");
  const bindings: Record<string, string> = {};
  for (const row of result.suggestions) {
    const field = observation.observation.fields.find((f) => f.ref === row.fieldRef);
    if (!field || !requested.includes(row.fieldRef))
      throw new Error("현재 양식과 다른 제안입니다.");
    if (row.materialRef === null) continue;
    const material = materials.find((m) => m.materialRef === row.materialRef);
    if (!material || bindingProblem(field, material))
      throw new Error("입력 조건에 맞지 않는 제안입니다.");
    bindings[row.fieldRef] = row.materialRef;
  }
  return bindings;
}

export function bindingProblem(field: InputField, material: SelectedMaterial) {
  if (field.kind === "SELECT" || field.kind === "RADIO") {
    if (material.kind !== "profile") return "이 선택칸에는 저장된 이력 항목을 연결해 주세요.";
    if (
      !material.text.trim() ||
      field.options?.filter((o) => !o.disabled && o.label === material.text).length !== 1
    )
      return "저장된 원문과 일치하는 선택지가 하나여야 합니다. 임의로 다른 값을 고르지 않습니다.";
  } else if (field.kind === "TEXT") {
    if (material.kind === "file") return "이 칸에는 답변이나 이력 항목을 선택해 주세요.";
    if (!material.text.trim()) return "답변이 비어 있습니다.";
    const count =
      field.lengthUnit === "UTF8_BYTE"
        ? new TextEncoder().encode(material.text).length
        : field.lengthUnit === "CODE_POINT"
          ? [...material.text].length
          : material.text.length;
    if (field.maxLength !== null && count > field.maxLength)
      return "허용 분량을 넘습니다. 원문을 임의로 줄이지 않습니다.";
  } else {
    if (material.kind !== "file") return "이 칸에는 첨부파일을 선택해 주세요.";
    if (!field.filePurpose || field.filePurpose === "OTHER")
      return "이 첨부칸의 용도를 더 확인해야 합니다.";
    if (field.filePurpose !== material.purpose) return "요구하는 증빙과 파일 용도가 다릅니다.";
    if (field.maxBytes !== null && material.file.sizeBytes > field.maxBytes)
      return "첨부 가능한 파일 크기를 넘습니다.";
    const mime = material.file.mimeType.toLowerCase(),
      name = material.file.name.toLowerCase();
    if (
      field.accept.length &&
      !field.accept.some((raw) => {
        const value = raw.toLowerCase();
        return value.startsWith(".")
          ? name.endsWith(value)
          : value.endsWith("/*")
            ? mime.startsWith(value.slice(0, -1))
            : mime === value;
      })
    )
      return "이 칸에서 허용하는 파일 형식이 아닙니다.";
  }
  return null;
}

/** 문항 원문이 같은 답변 또는 용도가 같은 유일한 파일만 제안한다. 의미 추측/원문 수정은 하지 않는다. */
export function suggestBindings(fields: InputField[], materials: SelectedMaterial[]) {
  const bindings: Record<string, string> = {};
  for (const field of fields) {
    const matches = materials.filter(
      (material) =>
        !bindingProblem(field, material) &&
        (material.kind === "file" ||
          (material.kind === "answer" && field.label.trim() === material.question.trim())),
    );
    if (matches.length === 1) bindings[field.ref] = matches[0].materialRef;
  }
  return bindings;
}

export function canReviewObservation(
  row: InputObservation,
  selection: MaterialSelection,
  now = Date.now(),
) {
  return (
    row.ownerId === selection.expectedOwnerId &&
    row.observation.postingId === selection.postingId &&
    row.observation.positionId === selection.positionId &&
    ["visible_text_and_file_fields", "visible_supported_fields.v2"].includes(row.coverage) &&
    Date.parse(row.expiresAt) > now
  );
}
