"use client";

import { useSyncExternalStore } from "react";

import type { JobPosting } from "@/features/job-posting/types";

/**
 * 나만의 일정: 수집되지 않은 공고도 직접 달력에 넣는다.
 * 로그인·서버 저장이 생기기 전까지 이 브라우저에만 저장한다.
 */
export type CustomSchedule = {
  id: string;
  companyName: string;
  title: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD */
  endDate: string;
  applyUrl: string;
};

export const CUSTOM_ID_PREFIX = "custom-";
const STORAGE_KEY = "b103.customSchedules";
const EMPTY: CustomSchedule[] = [];
const listeners = new Set<() => void>();
let memory: string | null = null;
let cached: { raw: string | null; value: CustomSchedule[] } = { raw: null, value: EMPTY };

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
    let value: CustomSchedule[] = [];
    try {
      value = raw ? (JSON.parse(raw) as CustomSchedule[]) : [];
    } catch {
      value = [];
    }
    cached = { raw, value };
  }
  return cached.value;
}

function write(next: CustomSchedule[]) {
  memory = JSON.stringify(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, memory);
  } catch {
    // 저장소를 못 쓰면 memory로만 기억한다
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function addCustomSchedule(schedule: Omit<CustomSchedule, "id">) {
  write([...snapshot(), { ...schedule, id: `${CUSTOM_ID_PREFIX}${Date.now()}` }]);
}

export function removeCustomSchedule(id: string) {
  write(snapshot().filter((schedule) => schedule.id !== id));
}

export function useCustomSchedules() {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

export function isCustomPosting(postingId: string) {
  return postingId.startsWith(CUSTOM_ID_PREFIX);
}

/** 달력·공고 창이 그대로 쓸 수 있게 공고 형태로 바꾼다 */
export function toJobPosting(schedule: CustomSchedule): JobPosting {
  return {
    id: schedule.id,
    companyName: schedule.companyName,
    companyType: "기타기업",
    title: schedule.title,
    employmentTypes: [],
    positions: [
      {
        id: `${schedule.id}-1`,
        name: schedule.title,
        category: "경영·사무",
        employmentType: "신입",
        questions: [],
        applyUrl: schedule.applyUrl,
        contentStatus: "empty",
      },
    ],
    startAt: `${schedule.startDate}T00:00:00+09:00`,
    endAt: `${schedule.endDate}T23:59:59+09:00`,
    writerCount: 0,
    viewCount: 0,
    bookmarkCount: 0,
    homepageVisitCount: 0,
    applyUrl: schedule.applyUrl,
    tags: ["내 일정"],
  };
}
