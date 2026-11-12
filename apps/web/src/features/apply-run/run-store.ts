/**
 * "자동 지원" 한 번의 진행 상황. 본 창이 쓰고 다람쥐 창이 읽는다.
 * 두 창은 같은 출처·같은 세션이라 localStorage를 함께 쓴다. 답변·문항 원문은 넣지 않고, 단계와 한 줄 안내만 둔다.
 */
export type RunMotion = "idle" | "filling" | "check" | "done";
export type RunSignal = {
  postingId: string;
  positionId: string;
  /** 말풍선 제목 (회사 · 직무) */
  title: string;
  /** 말풍선 본문 (지금 하는 일) */
  text: string;
  motion: RunMotion;
  /** 말풍선을 누르면 갈 화면 */
  href: string;
  /** 마지막으로 쓴 시각. 진행 중 신호는 오래되면 버린다. */
  at: number;
};

const KEY = "jobis.applyRun.v1";
const EVENT = "jobis:apply-run";
/** 진행 중 신호는 화면이 살아 있는 동안 계속 다시 쓴다. 이 시간 넘게 끊기면 화면이 닫힌 것으로 본다. */
export const RUN_STALE_MS = 20_000;
/** 사람을 기다리거나 끝난 신호는 이 시간 동안 남긴다. */
export const RUN_KEEP_MS = 30 * 60_000;

export function writeRun(signal: Omit<RunSignal, "at"> | null) {
  try {
    if (signal) window.localStorage.setItem(KEY, JSON.stringify({ ...signal, at: Date.now() }));
    else window.localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // 저장소를 못 써도 진행 자체는 계속된다 (다람쥐 안내만 빠진다)
  }
}

export function readRun(now = Date.now()): RunSignal | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const signal = JSON.parse(raw) as RunSignal;
    const age = now - signal.at;
    if (signal.motion === "filling" ? age > RUN_STALE_MS : age > RUN_KEEP_MS) return null;
    return signal;
  } catch {
    return null;
  }
}

/** 다른 창(storage)과 같은 창(직접 알림)의 변경을 모두 듣는다. */
export function subscribeRun(listener: () => void) {
  const onStorage = (event: StorageEvent) => event.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, listener);
  };
}
