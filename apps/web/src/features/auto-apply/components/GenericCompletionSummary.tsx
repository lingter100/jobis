export type GenericCompletion = {
  schemaVersion: "generic-completion.v1";
  blocked: boolean;
  approvedFileCount: number;
  missingRequired: { elementRef: string; label: string; kind: "field" | "file" }[];
  mismatchedApproved: { elementRef: string; label: string; materialRef: string; reason: "ambiguous" | "changed" }[];
  pendingUploads: { elementRef: string; label: string }[];
  unresolvedFiles: { elementRef: string; label: string; required: boolean; approvedCandidateCount: number; reason: "approved_material_not_matched" | "no_confirmed_material_match" }[];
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
  return (
    <section aria-label="저장 전 항목 점검" className="mt-2 rounded border p-2">
      <p className="font-semibold">
        {value.blocked ? "저장 전에 확인할 항목이 있어 멈췄습니다." : "현재 화면의 저장 전 항목 점검 기록입니다."}
      </p>
      <p>승인한 첨부 자료 {value.approvedFileCount}개 · 첨부 완료 수를 뜻하지 않습니다.</p>
      {groups.filter((group) => group.rows.length > 0).map((group) => (
        <details key={group.title} className="mt-1">
          <summary>{group.title} {group.rows.length}개</summary>
          <ul className="mt-1 list-inside list-disc">
            {group.rows.map((row, index) => <li key={`${row.elementRef}:${index}`}>{row.label || "이름 없는 항목"}</li>)}
          </ul>
        </details>
      ))}
      {value.blocked && <p className="mt-1">기존 입력·첨부를 반복하지 않고 빠진 자료와 항목을 확인해 주세요. 현재 기록만으로 저장 완료를 확인할 수 없습니다.</p>}
      <p className="mt-1">이 점검만으로 전체 지원서 입력·임시저장 완료를 판단하지 않습니다.</p>
    </section>
  );
}
