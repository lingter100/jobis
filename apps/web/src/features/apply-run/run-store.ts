/**
 * "자동 지원" 한 번의 진행 상황. 본 창이 쓰고 다람쥐 창이 읽는다.
 * 두 창은 같은 출처·같은 세션이라 localStorage를 함께 쓴다. 답변·문항 원문은 넣지 않고, 단계와 한 줄 안내만 둔다.
 */
export type RunMotion = "idle" | "filling" | "check" | "done";
export type RunSignal = {
  /** 이 진행을 시작한 계정. 다른 계정에는 보여 주지 않는다. */
  ownerId: string;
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
/** 사람을 기다리는 신호는 이 시간 동안 남긴다. */
export const RUN_KEEP_MS = 30 * 60_000;

/** 진행이 끝났거나(완료·실패·그만둠) 로그아웃하면 null을 써서 지운다. */
export function writeRun(signal: Omit<RunSignal, "at"> | null) {
  try {
    if (signal) window.localStorage.setItem(KEY, JSON.stringify({ ...signal, at: Date.now() }));
    else window.localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // 저장소를 못 써도 진행 자체는 계속된다 (다람쥐 안내만 빠진다)
  }
}

/** 저장된 신호가 이 계정이 지금 볼 것인지. 계정이 다르거나(계정 표시가 없던 예전 신호 포함) 오래됐으면 버린다. */
export function runFor(signal: RunSignal | null, ownerId: string, now: number): RunSignal | null {
  if (!signal || !ownerId || signal.ownerId !== ownerId) return null;
  const age = now - signal.at;
  if (signal.motion === "filling" ? age > RUN_STALE_MS : age > RUN_KEEP_MS) return null;
  return signal;
}

/** ownerId: 지금 로그인한 계정. 로그인하지 않았으면 빈 문자열을 넘긴다. */
export function readRun(ownerId: string, now = Date.now()): RunSignal | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? runFor(JSON.parse(raw) as RunSignal, ownerId, now) : null;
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
