import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createPetController,
  normalizePetPrefs,
  PET_SIZES,
  petBounds,
  clampPetBounds,
} from "./pet-window.mjs";

const PRIMARY = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND = { x: 1920, y: 0, width: 1280, height: 984 };

function fixture(saved) {
  const dir = mkdtempSync(join(tmpdir(), "jobis-pet-"));
  const file = join(dir, "pet-window.json");
  if (saved) writeFileSync(file, typeof saved === "string" ? saved : JSON.stringify(saved));
  const calls = [];
  const window = {
    bounds: null,
    visible: false,
    isDestroyed: () => false,
    isVisible: () => window.visible,
    getBounds: () => window.bounds,
    setBounds: (bounds) => {
      window.bounds = bounds;
      calls.push("bounds");
    },
    showInactive: () => {
      window.visible = true;
      calls.push("show");
    },
    hide: () => {
      window.visible = false;
      calls.push("hide");
    },
  };
  const changes = [];
  const controller = createPetController({
    window,
    file,
    workAreas: () => [PRIMARY, SECOND],
    onChange: (state) => changes.push(state),
  });
  return {
    window,
    calls,
    changes,
    controller,
    saved: () => JSON.parse(readFileSync(file, "utf8")),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test("pet prefs keep only known values", () => {
  assert.deepEqual(normalizePetPrefs(null), { mode: "full", shown: "full", anchor: null });
  assert.deepEqual(normalizePetPrefs({ mode: "tiny", shown: "hidden", anchor: { x: "1", y: 2 } }), {
    mode: "full",
    shown: "full",
    anchor: null,
  });
  assert.deepEqual(normalizePetPrefs({ mode: "hidden", shown: "mini", anchor: { x: 10.4, y: 20.6 } }), {
    mode: "hidden",
    shown: "mini",
    anchor: { x: 10, y: 21 },
  });
  // 보이는 방식이면 shown은 항상 그 방식과 같다.
  assert.equal(normalizePetPrefs({ mode: "mini", shown: "full" }).shown, "mini");
});

test("pet starts at the bottom-right corner of the primary display", () => {
  assert.deepEqual(petBounds(PET_SIZES.full, null, [PRIMARY, SECOND]), {
    x: 1920 - 16 - 280,
    y: 1040 - 12 - 270,
    width: 280,
    height: 270,
  });
});

test("pet keeps its bottom-right corner when the size changes", () => {
  const anchor = { x: 900, y: 600 };
  const full = petBounds(PET_SIZES.full, anchor, [PRIMARY, SECOND]);
  const mini = petBounds(PET_SIZES.mini, anchor, [PRIMARY, SECOND]);
  for (const bounds of [full, mini])
    assert.deepEqual({ x: bounds.x + bounds.width, y: bounds.y + bounds.height }, anchor);
});

test("pet stays inside the display it was moved to", () => {
  // 작게 접은 채 둘째 화면 왼쪽 위 구석에 둔 경우: 펼쳐도 화면 밖으로 나가지 않는다.
  const anchor = { x: SECOND.x + 80, y: 95 };
  assert.deepEqual(petBounds(PET_SIZES.mini, anchor, [PRIMARY, SECOND]), {
    x: SECOND.x + 4,
    y: 3,
    ...PET_SIZES.mini,
  });
  assert.deepEqual(petBounds(PET_SIZES.full, anchor, [PRIMARY, SECOND]), {
    x: SECOND.x,
    y: 0,
    ...PET_SIZES.full,
  });
});

test("pet returns to the primary display when its display is gone", () => {
  const anchor = { x: SECOND.x + 600, y: 500 };
  assert.deepEqual(
    petBounds(PET_SIZES.mini, anchor, [PRIMARY]),
    petBounds(PET_SIZES.mini, null, [PRIMARY]),
  );
});

test("pet controller switches modes, remembers them and reports changes", () => {
  const { window, calls, changes, controller, saved, cleanup } = fixture();
  try {
    controller.apply();
    assert.equal(window.visible, true);
    assert.equal(window.bounds.width, PET_SIZES.full.width);

    assert.deepEqual(controller.setMode("mini"), { mode: "mini", shown: "mini" });
    assert.deepEqual(
      { width: window.bounds.width, height: window.bounds.height },
      PET_SIZES.mini,
    );
    assert.equal(window.bounds.x + window.bounds.width, 1920 - 16);

    assert.deepEqual(controller.setMode("hidden"), { mode: "hidden", shown: "mini" });
    assert.equal(window.visible, false);
    assert.deepEqual(saved(), { mode: "hidden", shown: "mini", anchor: null });

    // 모르는 값은 무시하고 지금 상태를 돌려준다.
    assert.deepEqual(controller.setMode("gone"), { mode: "hidden", shown: "mini" });
    assert.deepEqual(changes, [
      { mode: "mini", shown: "mini" },
      { mode: "hidden", shown: "mini" },
    ]);
    assert.equal(calls.at(-1), "hide");
  } finally {
    cleanup();
  }
});

test("pet controller restores a saved hidden state and a moved position", () => {
  const { window, controller, saved, cleanup } = fixture({
    mode: "hidden",
    shown: "mini",
    anchor: { x: 700, y: 500 },
  });
  try {
    controller.apply();
    assert.equal(window.visible, false);

    controller.setMode("mini");
    assert.deepEqual(window.bounds, { x: 700 - 76, y: 500 - 92, width: 76, height: 92 });

    // 사용자가 끌어 옮긴 뒤
    window.bounds = { x: 100, y: 200, width: 76, height: 92 };
    controller.rememberPosition();
    assert.deepEqual(saved().anchor, { x: 176, y: 292 });
    controller.setMode("full");
    assert.deepEqual(window.bounds, { x: 0, y: 22, width: 280, height: 270 });

    controller.resetPosition();
    assert.equal(saved().anchor, null);
    assert.deepEqual(window.bounds, petBounds(PET_SIZES.full, null, [PRIMARY, SECOND]));
  } finally {
    cleanup();
  }
});

test("pet controller falls back to defaults when the saved file is broken", () => {
  const { controller, cleanup } = fixture("{not json");
  try {
    assert.deepEqual(controller.state(), { mode: "full", shown: "full" });
  } finally {
    cleanup();
  }
});

test("pet grows while a question is shown and keeps its corner", () => {
  const { window, controller, saved, cleanup } = fixture();
  try {
    controller.apply();
    const corner = { x: window.bounds.x + window.bounds.width, y: window.bounds.y + window.bounds.height };
    controller.setAsking(true);
    // 질문 말풍선이 들어가게 커지고, 오른쪽 아래 모서리는 그대로다.
    assert.equal(window.bounds.width, PET_SIZES.ask.width);
    assert.equal(window.bounds.height, PET_SIZES.ask.height);
    assert.deepEqual({ x: window.bounds.x + window.bounds.width, y: window.bounds.y + window.bounds.height }, corner);
    // 작게 접어 둔 동안에는 키우지 않는다.
    controller.setMode("mini");
    assert.equal(window.bounds.width, PET_SIZES.mini.width);
    controller.setMode("full");
    assert.equal(window.bounds.height, PET_SIZES.ask.height);
    controller.setAsking(false);
    assert.deepEqual(window.bounds, petBounds(PET_SIZES.full, null, [PRIMARY, SECOND]));
    // 질문 중의 크기는 저장하는 표시 방식에 섞이지 않는다.
    assert.equal(saved().shown, "full");
  } finally {
    cleanup();
  }
});

test("drag bounds stay within the display work area, including above the taskbar", () => {
  const area = { x: -1280, y: 0, width: 1280, height: 720 };
  const bounds = { x: -1350, y: 700, width: 76, height: 92 };
  const clamped = { ...bounds, x: -1280, y: 628 };
  assert.deepEqual(clampPetBounds(bounds, area), clamped);
  assert.deepEqual(clampPetBounds(clamped, area), clamped);
  assert.deepEqual(clampPetBounds({ x: 1800, y: 1000, width: 280, height: 270 }, PRIMARY),
    { x: 1640, y: 770, width: 280, height: 270 });
});

test("transparent leading space does not stop the visible pet at the top or left", () => {
  const bounds = { x: -140, y: -126, width: 280, height: 270 };
  const inset = { left: 92, top: 110 };
  assert.deepEqual(clampPetBounds(bounds, PRIMARY, inset), { ...bounds, x: -92, y: -110 });
  assert.deepEqual(clampPetBounds({ ...bounds, x: 1800, y: 1000 }, PRIMARY, inset),
    { ...bounds, x: 1640, y: 770 });
});
