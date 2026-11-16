// 다람쥐 창의 표시 방식(전체·작게·숨김)과 자리를 정하고 기억한다.
// Electron 객체는 인자로만 받는다. 창 없이도 계산과 저장을 시험할 수 있게 하기 위해서다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const PET_SIZES = {
  full: { width: 280, height: 270 },
  // 확인이 필요한 칸을 묻는 동안의 크기. 질문 말풍선(제목·안내 2~3줄·입력칸·단추)이 280x270에는 들어가지 않아 제목 줄이 잘렸다.
  ask: { width: 320, height: 400 },
  mini: { width: 76, height: 92 },
};
// 화면 구석에서 띄우는 간격 (오른쪽, 아래)
const MARGIN = { x: 16, y: 12 };
const DEFAULT_PREFS = { mode: "full", shown: "full", anchor: null };

const isShown = (mode) => mode === "full" || mode === "mini";
const isMode = (mode) => isShown(mode) || mode === "hidden";

/** 저장 파일은 사용자가 고치거나 깨질 수 있으므로 아는 값만 받아들인다. */
export function normalizePetPrefs(raw) {
  const value = raw && typeof raw === "object" ? raw : {};
  const mode = isMode(value.mode) ? value.mode : DEFAULT_PREFS.mode;
  const shown = isShown(mode) ? mode : isShown(value.shown) ? value.shown : DEFAULT_PREFS.shown;
  const anchor =
    value.anchor && Number.isFinite(value.anchor.x) && Number.isFinite(value.anchor.y)
      ? { x: Math.round(value.anchor.x), y: Math.round(value.anchor.y) }
      : null;
  return { mode, shown, anchor };
}

export function readPetPrefs(file) {
  try {
    return normalizePetPrefs(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function writePetPrefs(file, prefs) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(prefs));
  } catch {
    // 저장하지 못해도 이번 실행에서는 그대로 동작한다 (다음 실행에서 기본 자리로 돌아갈 뿐이다)
  }
}

const within = (area, point) =>
  point.x > area.x &&
  point.x <= area.x + area.width &&
  point.y > area.y &&
  point.y <= area.y + area.height;
const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));

/**
 * 창을 놓을 자리. anchor는 창의 오른쪽 아래 모서리다.
 * 모서리를 기준으로 삼아야 전체↔작게로 크기가 바뀌어도 다람쥐가 같은 구석에 머문다.
 * workAreas의 첫 항목은 주 화면이다. anchor가 없거나 지금 연결된 화면 밖이면 주 화면 오른쪽 아래로 돌아간다.
 */
export function petBounds(size, anchor, workAreas) {
  const area = (anchor && workAreas.find((item) => within(item, anchor))) || workAreas[0];
  const corner =
    anchor && within(area, anchor)
      ? anchor
      : { x: area.x + area.width - MARGIN.x, y: area.y + area.height - MARGIN.y };
  return {
    x: clamp(corner.x - size.width, area.x, area.x + area.width - size.width),
    y: clamp(corner.y - size.height, area.y, area.y + area.height - size.height),
    width: size.width,
    height: size.height,
  };
}

/** 화면 밖으로 밀린 창을 가장자리에서 조금 안쪽으로 되돌린다. */
export function recoverPetBounds(bounds, area, includeEdge = false) {
  const inset = 12;
  const recover = (position, start, end) => {
    if (position < start || (includeEdge && position === start))
      return Math.min(start + inset, end);
    if (position > end || (includeEdge && position === end))
      return Math.max(end - inset, start);
    return position;
  };
  const right = Math.max(area.x, area.x + area.width - bounds.width);
  const bottom = Math.max(area.y, area.y + area.height - bounds.height);
  return {
    ...bounds,
    x: recover(bounds.x, area.x, right),
    y: recover(bounds.y, area.y, bottom),
  };
}

/**
 * @param {{ window: import("electron").BrowserWindow, file: string,
 *   workAreas: () => { x: number, y: number, width: number, height: number }[],
 *   onChange?: (state: { mode: string, shown: string }) => void }} options
 */
export function createPetController({ window, file, workAreas, onChange }) {
  let prefs = readPetPrefs(file);
  let asking = false;
  const state = () => ({ mode: prefs.mode, shown: prefs.shown });
  const update = (next) => {
    prefs = { ...prefs, ...next };
    writePetPrefs(file, prefs);
  };
  // 숨김 상태에서도 다음에 보일 크기로 맞춰 둔다.
  const place = () => {
    if (window.isDestroyed()) return;
    window.setBounds(petBounds(PET_SIZES[asking && prefs.shown === "full" ? "ask" : prefs.shown], prefs.anchor, workAreas()));
  };
  const apply = () => {
    if (window.isDestroyed()) return;
    if (prefs.mode === "hidden") return window.hide();
    place();
    if (!window.isVisible()) window.showInactive();
  };
  return {
    state,
    place,
    apply,
    setMode(mode) {
      if (!isMode(mode)) return state();
      update({ mode, shown: isShown(mode) ? mode : prefs.shown });
      apply();
      onChange?.(state());
      return state();
    },
    /** 질문이 떠 있는 동안 창을 키우고, 끝나면 원래 크기로 돌린다. 오른쪽 아래 모서리는 그대로 둔다. */
    setAsking(value) {
      if (asking === !!value) return;
      asking = !!value;
      if (prefs.mode !== "hidden") place();
    },
    resetPosition() {
      update({ anchor: null });
      apply();
      return state();
    },
    /** 사용자가 끌어 옮긴 뒤의 자리를 기억한다. */
    rememberPosition() {
      if (window.isDestroyed()) return;
      const bounds = window.getBounds();
      update({ anchor: { x: bounds.x + bounds.width, y: bounds.y + bounds.height } });
    },
  };
}
