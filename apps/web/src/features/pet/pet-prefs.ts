/**
 * 다람쥐 창의 화면 쪽 설정. 본 창의 설정 화면이 쓰고 다람쥐 창이 읽는다.
 * 두 창은 같은 출처·같은 세션이라 localStorage를 함께 쓴다 (진행 신호 run-store와 같은 방식).
 * 창의 크기·자리처럼 PC 앱이 다루는 값은 여기 두지 않는다 (pet-window.ts).
 */
import { useSyncExternalStore } from "react";

export type PetPrefs = {
  /** 전체 보기에서 말풍선으로 진행 내용을 보여 준다. */
  bubble: boolean;
  /** 작게 보는 중에 확인이 필요하거나 입력이 끝나면 전체 보기로 편다. */
  autoExpand: boolean;
};

const KEY = "jobis.pet.prefs.v1";
const EVENT = "jobis:pet-prefs";
const DEFAULTS: PetPrefs = { bubble: true, autoExpand: true };

// useSyncExternalStore는 값이 같으면 같은 객체를 돌려받아야 한다. 저장된 글자가 바뀔 때만 다시 만든다.
let cachedRaw: string | null = null;
let cached: PetPrefs = DEFAULTS;

function readPetPrefs(): PetPrefs {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    // 저장소를 못 읽으면 기본값으로 동작한다
  }
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  cached = DEFAULTS;
  try {
    const saved = raw ? (JSON.parse(raw) as Partial<PetPrefs>) : {};
    cached = {
      bubble: typeof saved.bubble === "boolean" ? saved.bubble : DEFAULTS.bubble,
      autoExpand: typeof saved.autoExpand === "boolean" ? saved.autoExpand : DEFAULTS.autoExpand,
    };
  } catch {
    // 깨진 값은 기본값으로 본다
  }
  return cached;
}

export function writePetPrefs(change: Partial<PetPrefs>) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...readPetPrefs(), ...change }));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // 저장소를 못 쓰면 설정이 바뀌지 않을 뿐이다
  }
}

/** 다른 창(storage)과 같은 창(직접 알림)의 변경을 모두 듣는다. */
function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => event.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, listener);
  };
}

export function usePetPrefs(): PetPrefs {
  return useSyncExternalStore(subscribe, readPetPrefs, () => DEFAULTS);
}
