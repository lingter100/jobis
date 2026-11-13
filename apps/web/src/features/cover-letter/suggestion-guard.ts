export type CoverLetterSuggestionSnapshot = {
  itemId: string;
  question: string;
  answer: string;
  maxLength: number;
};

/** 요청 이후 문항·답변·제한이 달라졌으면 늦게 도착한 AI 결과를 적용하지 않는다. */
export function canApplyCoverLetterSuggestion(
  requested: CoverLetterSuggestionSnapshot,
  current: CoverLetterSuggestionSnapshot,
) {
  return (
    requested.itemId === current.itemId &&
    requested.question === current.question &&
    requested.answer === current.answer &&
    requested.maxLength === current.maxLength
  );
}
