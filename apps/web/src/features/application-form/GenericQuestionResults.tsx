import type { GenericQuestionCollection } from "./workspace-api";
import { formatDateTime } from "@/lib/date";

const reasons: Record<string, string> = {
  LOGIN_REQUIRED: "로그인이 필요한 화면이 남아 있습니다.",
  AUTH_REQUIRED: "로그인이 필요한 화면이 남아 있습니다.",
  NEEDS_USER_INPUT: "직무 선택·동의 등 사용자 확인이 필요한 단계가 남아 있습니다.",
  WRITE_BLOCKED: "입력이나 저장이 필요한 다음 단계는 문항 조회 범위에서 진행하지 않았습니다.",
  REQUEST_BLOCKED: "읽기 전용 조회로 확인할 수 없는 요청이 있었습니다.",
  NAVIGATION_BLOCKED: "자동으로 이동할 수 없는 화면이 있었습니다.",
  STEP_LIMIT: "이번 조회의 단계 한도에 도달했습니다.",
  NO_QUESTIONS_OBSERVED: "현재 확인한 화면에서는 자기소개서 문항을 찾지 못했습니다.",
  QUESTION_TEXT_TRUNCATED: "일부 문항 원문을 끝까지 읽지 못했습니다.",
  USER_ACTION_REQUIRED: "직무 선택·동의 등 사용자 확인이 필요한 단계가 남아 있습니다.",
  QUESTION_WRITE_BLOCKED: "쓰기 요청이 필요한 화면은 진행하지 않았습니다.",
  QUESTION_ORIGIN_CHANGED: "다른 사이트로 연결되는 화면은 별도 확인이 필요합니다.",
  EXPLORATION_LIMIT_REACHED: "이번 조회의 단계 한도에 도달했습니다.",
  PC_GENERIC_PAGE_CHANGED: "읽는 동안 화면이 계속 바뀌어 일부 문항 확인을 중단했습니다.",
  PC_GENERIC_ELEMENT_CHANGED: "입력칸이 바뀌어 해당 문항 확인을 중단했습니다.",
  MODEL_LABEL_TRUNCATED: "일부 긴 문항은 모델이 전체 내용을 판단하지 못했습니다.",
  QUESTION_LENGTH_CONFLICT: "화면의 분량 제한 안내가 서로 달라 추가 확인이 필요합니다.",
};

export function GenericQuestionResults({
  collection,
  onUseQuestion,
}: {
  collection: GenericQuestionCollection;
  onUseQuestion?: (question: {
    question: string;
    maxLength: number;
    requiresConfirmation?: boolean;
  }) => void;
}) {
  const count = collection.pages.reduce((sum, page) => sum + page.questions.length, 0);
  return (
    <section
      className="space-y-3 border-t border-[#f0f0ee] pt-5 text-[13px]"
      aria-label="저장된 지원 페이지 문항"
    >
      <h3 className="text-[15px] font-semibold">지원 페이지에서 찾은 문항 후보 · 확인 필요</h3>
      <p className="leading-[1.6] text-[#5c5e68]">
        모델이 고른 입력칸의 원문으로, 학력·어학 같은 일반 질문이 섞일 수 있습니다. 사용할 문항을
        확인해 주세요. 이 계정의 공고·직무에 저장되어 다시 볼 수 있습니다. 아직 열지 않은 단계나
        선택 조건의 문항까지 모두 확인했다는 뜻은 아닙니다.
      </p>
      <p className="text-xs text-[#8a8c95]">
        확인 시각: {formatDateTime(collection.observedAt)} · 확인한 화면 {collection.pages.length}개
        · 문항 {count}개
      </p>
      {count === 0 && (
        <p className="text-[#5c5e68]">
          이번 조회에서는 문항을 찾지 못했습니다. 지원서에 문항이 없다고 확정할 수는 없습니다.
        </p>
      )}
      {collection.pages.map((page, pageIndex) => (
        <article key={`${page.pageHash}:${pageIndex}`} className="space-y-3">
          <a
            className="font-semibold underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
            href={page.pageUrl}
            target="_blank"
            rel="noreferrer"
          >
            확인한 지원 화면 {pageIndex + 1}
          </a>
          {page.questions.map((q) => (
            <div key={q.fieldRef} className="space-y-1.5 border-t border-[#f0f0ee] pt-3">
              <p className="text-sm leading-[1.6] whitespace-pre-wrap">{q.text}</p>
              <p className="text-xs text-[#8a8c95]">
                {q.required === true ? "필수" : q.required === false ? "선택" : "필수 여부 미확인"}
                {" · "}
                {q.maxLength !== null && q.lengthUnit
                  ? `최대 ${q.maxLength.toLocaleString("ko-KR")}${q.lengthUnit === "UTF8_BYTE" ? "바이트" : q.lengthUnit === "UNSUPPORTED_WORD" ? "단어" : "자(사이트 입력칸 기준)"}`
                  : "분량 제한 미확인"}
              </p>
              {onUseQuestion && (
                <button
                  className="inline-flex h-8 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold hover:bg-[#f6f6f4]"
                  type="button"
                  onClick={() =>
                    onUseQuestion({
                      question: q.text,
                      maxLength: q.lengthUnit === "UTF16" ? (q.maxLength ?? 0) : 0,
                      requiresConfirmation: true,
                    })
                  }
                >
                  이 문항을 편집기에 사용
                </button>
              )}
            </div>
          ))}
        </article>
      ))}
      {collection.unreadReasons.length > 0 && (
        <div className="rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2.5 text-[13px] text-[#5c5e68]">
          <p className="font-semibold text-[#1c1d22]">추가 확인이 필요한 부분</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
            {collection.unreadReasons.map((reason) => (
              <li key={reason}>
                {reasons[reason] || "일부 단계·조건을 끝까지 확인하지 못했습니다."}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
