export type GenericCompletion = {
  schemaVersion: "generic-completion.v1";
  blocked: boolean;
  approvedFileCount: number;
  missingRequired: { elementRef: string; label: string; kind: "field" | "file" }[];
  mismatchedApproved: {
    elementRef: string;
    label: string;
    materialRef: string;
    reason: "ambiguous" | "changed";
  }[];
  pendingUploads: { elementRef: string; label: string }[];
  unresolvedFiles: {
    elementRef: string;
    label: string;
    required: boolean;
    approvedCandidateCount: number;
    reason: "approved_material_not_matched" | "no_confirmed_material_match";
  }[];
  remainingSourceRecords?: {
    sourceRecordRef: string;
    sourceGroupAlias: string;
    allocationId: string;
    status: "unassigned" | "assigned_unconfirmed";
  }[];
  coverage?: {
    schemaVersion: "generic-coverage.v1";
    pagesObserved: number;
    observedFields: number;
    confirmedFields: number;
    unprocessedFields: number;
    ambiguousFields: number;
    unavailableFields: number;
    existingUnverifiedFields: number;
    inactiveFields?: number;
    overflow: boolean;
    wholeFormComplete: false;
    items: {
      fieldKey: string;
      pageKey: string;
      elementRef: string;
      label: string;
      kind: "field" | "file";
      required: boolean;
      status:
        | "confirmed"
        | "unprocessed"
        | "ambiguous"
        | "unavailable"
        | "existing_unverified"
        | "inactive"
        | "user_filled";
      operationId?: string;
      materialRef?: string;
      triggerOperationId?: string;
      conditionStateSha256?: string;
      conditionFieldKey?: string;
    }[];
  } | null;
};

/** 입력 원문 없이 중앙이 확인한 저장 전 중단 이유를 보여 준다. */
export function GenericCompletionSummary({ value }: { value: GenericCompletion }) {
  if (value.schemaVersion !== "generic-completion.v1") return null;
  const groups = [
    { title: "필수 정보 미입력", rows: value.missingRequired },
    { title: "승인 자료와 현재 값 재확인", rows: value.mismatchedApproved },
    { title: "업로드 완료 미확인", rows: value.pendingUploads },
    { title: "첨부 자료 연결 미확인", rows: value.unresolvedFiles },
  ];
  const coverage = value.coverage?.schemaVersion === "generic-coverage.v1" ? value.coverage : null;
  const coverageLabels = {
    unprocessed: "아직 처리하지 않음",
    ambiguous: "항목 구분 또는 자료 연결이 불명확함",
    unavailable: "연결 가능한 승인 자료가 없음",
    existing_unverified: "기존 값의 원문 일치 미확인",
    user_filled: "사용자가 직접 입력함",
  };
  return (
    <section
      aria-label="저장 전 항목 점검"
      className="mt-2 rounded-md border border-[#ececea] px-3 py-2.5"
    >
      <p className="font-semibold text-[#1c1d22]">
        {value.blocked
          ? "저장 전에 확인할 항목이 있어 멈췄습니다."
          : "현재 화면의 저장 전 항목 점검 기록입니다."}
      </p>
      <p>승인한 첨부 자료 {value.approvedFileCount}개 · 첨부 완료 수를 뜻하지 않습니다.</p>
      {!!value.remainingSourceRecords?.length && (
        <p>
          이 반복 양식에 넣을 수 있다고 확인한 승인 이력 중 {value.remainingSourceRecords.length}
          개가 아직 입력 확인되지 않았습니다. 현재 한 행만 채웠다는 이유로 저장하지 않습니다.
        </p>
      )}
      {coverage && (
        <div className="mt-2" aria-label="관찰한 전체 입력 항목">
          <p>
            지금까지 확인한 화면 {coverage.pagesObserved}개 · 필수·선택 입력 항목{" "}
            {coverage.observedFields}개 중 화면 입력 확인 {coverage.confirmedFields}개
          </p>
          <p>
            미처리 {coverage.unprocessedFields}개 · 구분 불명확 {coverage.ambiguousFields}개 · 승인
            자료 없음 {coverage.unavailableFields}개 · 기존 값 미확인{" "}
            {coverage.existingUnverifiedFields}개
          </p>
          <p>
            화면 입력 확인은 서버 저장 확인이 아닙니다. 아직 열지 않은 단계나 조건부 항목이 남아
            있을 수 있습니다.
          </p>
          {coverage.overflow && (
            <p>
              항목명은 최대 256개까지 표시하며 전체 개수는 유지했습니다. 나머지 항목을 확인하기
              전에는 전체 완료로 판단하지 않습니다.
            </p>
          )}
          {!!coverage.inactiveFields && (
            <p>
              현재 선택 조건으로 비활성인 항목 {coverage.inactiveFields}개 · 입력 확인 수에는
              포함하지 않습니다.
            </p>
          )}
          {coverage.items.some(
            (item) => item.status !== "confirmed" && item.status !== "inactive",
          ) && (
            <details className="mt-1">
              <summary>처리되지 않은 항목 확인</summary>
              <ul className="mt-1 list-inside list-disc">
                {coverage.items
                  .filter((item) => item.status !== "confirmed" && item.status !== "inactive")
                  .map((item) => (
                    <li key={item.fieldKey}>
                      {item.label || "이름 없는 항목"} · {item.required ? "필수" : "선택"} ·{" "}
                      {coverageLabels[item.status as keyof typeof coverageLabels]}
                    </li>
                  ))}
              </ul>
            </details>
          )}
          {coverage.items.some((item) => item.status === "inactive") && (
            <details className="mt-1">
              <summary>현재 조건에서 비활성인 항목</summary>
              <ul className="mt-1 list-inside list-disc">
                {coverage.items
                  .filter((item) => item.status === "inactive")
                  .map((item) => (
                    <li key={item.fieldKey}>
                      {item.label || "이름 없는 항목"} · 조건을 다시 바꾸면 확인이 필요합니다.
                    </li>
                  ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {groups
        .filter((group) => group.rows.length > 0)
        .map((group) => (
          <details key={group.title} className="mt-1">
            <summary>
              {group.title} {group.rows.length}개
            </summary>
            <ul className="mt-1 list-inside list-disc">
              {group.rows.map((row, index) => (
                <li key={`${row.elementRef}:${index}`}>{row.label || "이름 없는 항목"}</li>
              ))}
            </ul>
          </details>
        ))}
      {value.blocked && (
        <p className="mt-1">
          기존 입력·첨부를 반복하지 않고 빠진 자료와 항목을 확인해 주세요. 현재 기록만으로 저장
          완료를 확인할 수 없습니다.
        </p>
      )}
      <p className="mt-1">이 점검만으로 전체 지원서 입력·임시저장 완료를 판단하지 않습니다.</p>
    </section>
  );
}
