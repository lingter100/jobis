// 지원서 틀마다의 정답 표시를 고른다. 사이트 이름의 앞머리가 틀 이름이다 (예: greeting-daou → greeting).
import { greenhouseTruth } from "./greenhouse.mjs";
import { greetingTruth } from "./greeting.mjs";
import { tossTruth } from "./toss.mjs";

const FRAMES = { greeting: greetingTruth, toss: tossTruth, greenhouse: greenhouseTruth };

/** @returns 틀 이름. 정답 표시를 아직 붙이지 않은 틀이면 null */
export function frameOf(siteName) {
  return Object.keys(FRAMES).find((frame) => siteName.startsWith(frame)) ?? null;
}

/** @returns 칸 번호 → 정답. 틀을 모르면 빈 표(채점할 칸 없음) */
export function truthFor(siteName, fields, person) {
  const frame = frameOf(siteName);
  return frame ? FRAMES[frame](fields, person) : {};
}
