export type StepState = "todo" | "run" | "wait" | "done" | "fail";
/** end: 더 바뀌지 않는 상태라 지켜보기를 끝낸다. */
export type InputInfo = { state: StepState; text: string; end?: true };

/** 자동 입력 작업 상태 → 자동 지원 화면의 안내 */
const INPUT: Record<string, InputInfo> = {
  queued: { state: "run", text: "PC가 작업을 받는 중입니다." },
  observing: { state: "run", text: "PC가 지원 페이지의 입력칸을 확인하고 있습니다." },
  input_queued: { state: "run", text: "승인한 자료의 입력을 시작합니다." },
  applying: { state: "run", text: "PC가 지원서를 채우고 있습니다." },
  awaiting_approval: { state: "wait", text: "문항과 자료 연결을 승인해 주세요." },
  waiting_auth: { state: "wait", text: "PC 앱이 연 채용 사이트 창에서 로그인해 주세요." },
  needs_review: { state: "wait", text: "작업이 멈췄습니다. 입력 내용을 확인해 주세요." },
  expired: { state: "wait", text: "기한이 끝났습니다. 다시 시작해 주세요." },
  input_verified: {
    state: "done",
    text: "입력값을 확인했습니다. 저장과 제출은 직접 해 주세요.",
    end: true,
  },
  submitted: {
    state: "done",
    text: "지원 완료로 표시했어요. 제출 결과는 채용 사이트에서 확인해 주세요.",
    end: true,
  },
  failed: {
    state: "fail",
    text: "작업을 이어가지 못했어요. 입력된 내용을 확인한 뒤 ‘다시 이어가기’를 눌러 주세요.",
    end: true,
  },
  cancelled: {
    state: "wait",
    text: "자동 입력을 그만뒀어요. 다시 하려면 ‘다시 이어가기’를 눌러 주세요.",
    end: true,
  },
};
/**
 * 이 화면이 모르는 상태 값. 진행 중인 새 상태일 수 있어 끝난 것으로 보지 않고 계속 지켜보되,
 * "진행 중"으로 두지 않아 시작 단추가 막히지 않게 한다.
 */
const UNKNOWN_INPUT: InputInfo = {
  state: "wait",
  text: "PC 작업 상태를 확인하지 못했어요. 자동 입력 화면에서 확인해 주세요.",
};

export const inputInfo = (state: string): InputInfo => INPUT[state] ?? UNKNOWN_INPUT;
