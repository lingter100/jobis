"use client";

import { useSyncExternalStore } from "react";

/**
 * 즐겨찾기한 공고 id. 로그인·서버 저장이 생기기 전까지 이 브라우저에만 저장한다.
 * 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서는 화면을 연 동안만 기억한다.
 */
const STORAGE_KEY = "b103.starredPostings";
const EMPTY = new Set<string>();
const listeners = new Set<() => void>();
let memory: string | null = null;
let cached: { raw: string | null; value: Set<string> } = { raw: null, value: EMPTY };

function read(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? memory;
  } catch {
    return memory;
  }
}

function snapshot() {
  const raw = read();
  if (raw !== cached.raw) {
    let ids: string[] = [];
    try {
      ids = raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      ids = [];
    }
    cached = { raw, value: new Set(ids) };
  }
  return cached.value;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function toggleStarred(postingId: string) {
  const next = new Set(snapshot());
  if (next.has(postingId)) next.delete(postingId);
  else next.add(postingId);
  memory = JSON.stringify([...next]);
  try {
    window.localStorage.setItem(STORAGE_KEY, memory);
  } catch {
    // 저장소를 못 쓰면 memory로만 기억한다
  }
  listeners.forEach((listener) => listener());
}

export function useStarredPostings() {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}
