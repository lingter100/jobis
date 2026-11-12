import type { LgFormMetadata, LgQuestionCollection } from "./workspace-api";

export function LgSectorQuestions({
  sector,
  form,
}: {
  sector: LgQuestionCollection["sectors"][number];
  form?: LgFormMetadata;
}) {
  const questions = form?.questions.filter((q) => q.sectorId === sector.id) ?? [];
  if (questions.length) {
    const matches =
      sector.status === "observed" &&
      questions.length === sector.questions.length &&
      questions.every((q, i) => q.text.trim() === sector.questions[i].text.trim());
    return (
      <>
        <p className="text-[13px] leading-[1.6] text-[#5c5e68]">
          로그인 후 LG가 이 모집 분야로 반환한 문항입니다. 필수 여부와 개인 조건에 따른 추가 문항은
          미확인입니다.
        </p>
        {!matches && (
          <p className="text-[13px] text-[#b0452f]">
            분야 미리보기와 작성 양식이 일치하는지 추가 확인이 필요합니다.
          </p>
        )}
        {questions.map((q) => (
          <div key={q.sequence} className="space-y-1.5 rounded-md bg-[#f6f6f4] px-3.5 py-3">
            <p className="text-[13px] font-semibold">
              {q.sequence}. {q.title}
            </p>
            <p className="text-sm leading-[1.6] whitespace-pre-wrap">{q.text}</p>
            {q.guide && (
              <p className="text-[13px] whitespace-pre-wrap text-[#5c5e68]">작성 안내: {q.guide}</p>
            )}
            <p className="text-xs text-[#8a8c95]">
              분량: {q.minLength == null ? "최소 미확인" : `최소 ${q.minLength}자`} ·{" "}
              {q.maxLength == null ? "최대 미확인" : `최대 ${q.maxLength}자`} (LG 입력기 기준, 공백
              포함)
            </p>
          </div>
        ))}
        {!matches && sector.previewText && (
          <details className="text-[13px] text-[#5c5e68]">
            <summary className="w-fit cursor-pointer hover:text-[#1c1d22]">
              분야 미리보기 비교
            </summary>
            <p className="mt-1.5 whitespace-pre-wrap">{sector.previewText}</p>
          </details>
        )}
      </>
    );
  }
  return (
    <>
      {sector.status === "observed" ? (
        sector.questions.map((q) => (
          <div key={q.order} className="rounded-md bg-[#f6f6f4] px-3.5 py-3">
            <p className="text-sm leading-[1.6] whitespace-pre-wrap">
              {q.order}. {q.text}
            </p>
          </div>
        ))
      ) : sector.status === "unparsed" ? (
        <>
          <p className="text-[13px] text-[#5c5e68]">문항 구분을 확인해야 하는 미리보기입니다.</p>
          <p className="text-sm leading-[1.6] whitespace-pre-wrap">{sector.previewText}</p>
        </>
      ) : (
        <p className="text-[13px] text-[#5c5e68]">
          {sector.status === "needs_auth"
            ? "LG 로그인이 필요합니다."
            : sector.status === "unavailable"
              ? "LG에서 문항 미리보기를 제공하지 않았습니다. 문항이 없다는 뜻은 아닙니다."
              : "이 분야의 문항을 확인하지 못했습니다. 다시 조회해 주세요."}
        </p>
      )}
      <p className="text-xs leading-5 text-[#8a8c95]">
        {form?.status === "needs_auth"
          ? "로그인 후 분량까지 확인할 수 있습니다."
          : form?.status === "observed"
            ? "LG가 이 분야의 분량 정보를 반환하지 않았습니다. 다른 분야의 분량을 적용하지 않습니다."
            : "이 분야의 작성 양식·분량은 확인되지 않았습니다."}
      </p>
    </>
  );
}
