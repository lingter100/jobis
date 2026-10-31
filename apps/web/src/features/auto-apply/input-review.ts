import type { MaterialCategory } from "@/features/career-profile/types";

export type MaterialSelection = {
  expectedOwnerId: string;
  postingId: string;
  positionId: string;
  answers: { documentId: string; itemId: string; revision: number }[];
  files: { materialId: string; fileId: string; revision: number }[];
  profile?: { rowId: string; fieldKey: string; revision: number }[];
};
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
