// 다람쥐 창 설정 IPC. preload도 이 파일의 채널 이름을 쓰므로 Node 전용 모듈을 불러오지 않는다.
export const PET_GET_CHANNEL = "jobis:pet:get";
export const PET_SET_MODE_CHANNEL = "jobis:pet:set-mode";
export const PET_RESET_POSITION_CHANNEL = "jobis:pet:reset-position";
export const PET_MOVE_CHANNEL = "jobis:pet:move";
export const PET_INSET_CHANNEL = "jobis:pet:inset";
export const PET_HIT_CHANNEL = "jobis:pet:hit";
export const PET_STATE_CHANNEL = "jobis:pet:state";

// 본 창(설정 화면)과 다람쥐 창(접기 단추)만 부를 수 있다.
function authorized(event, windows, origin) {
  if (!windows.some((window) => window && !window.isDestroyed() && event.sender === window.webContents))
    return false;
  try {
    return new URL(event.senderFrame.url).origin === origin;
  } catch {
    return false;
  }
}

export function registerPetIpc({ ipcMain, getWindows, controller, origin, moveMini, setInset, finishMiniMove = () => controller.rememberPosition() }) {
  const guarded = (run) => (event, ...args) =>
    authorized(event, getWindows(), origin) ? run(...args) : null;
  ipcMain.handle(PET_GET_CHANNEL, guarded(() => controller.state()));
  ipcMain.handle(PET_SET_MODE_CHANNEL, guarded((mode) => controller.setMode(mode)));
  ipcMain.handle(PET_RESET_POSITION_CHANNEL, guarded(() => controller.resetPosition()));
  ipcMain.handle(PET_HIT_CHANNEL, (event, interactive) => {
    const [, pet] = getWindows();
    if (!authorized(event, [pet], origin) || typeof interactive !== "boolean") return;
    pet.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  ipcMain.handle(PET_INSET_CHANNEL, (event, inset) => {
    const [, pet] = getWindows();
    if (!authorized(event, [pet], origin)) return;
    const bounds = pet.getBounds();
    if (!Number.isFinite(inset?.left) || inset.left < 0 || inset.left >= bounds.width ||
        !Number.isFinite(inset?.top) || inset.top < 0 || inset.top >= bounds.height) return;
    setInset?.(inset);
  });
  ipcMain.handle(PET_MOVE_CHANNEL, (event, offset) => {
    const [, pet] = getWindows();
    if (!authorized(event, [pet], origin) || controller.state().mode === "hidden") return;
    if (offset === null) return finishMiniMove();
    const { width, height } = pet.getBounds();
    if (!Number.isFinite(offset?.x) || offset.x < 0 || offset.x >= width ||
        !Number.isFinite(offset?.y) || offset.y < 0 || offset.y >= height) return;
    moveMini?.(offset);
  });
  return () => {
    ipcMain.removeHandler(PET_HIT_CHANNEL);
    ipcMain.removeHandler(PET_INSET_CHANNEL);
    ipcMain.removeHandler(PET_MOVE_CHANNEL);
    ipcMain.removeHandler(PET_GET_CHANNEL);
    ipcMain.removeHandler(PET_SET_MODE_CHANNEL);
    ipcMain.removeHandler(PET_RESET_POSITION_CHANNEL);
  };
}

/** 알림 영역 메뉴처럼 화면 밖에서 바꾼 것도 두 창이 바로 따라가게 알린다. */
export function broadcastPetState(windows, state) {
  for (const window of windows)
    if (window && !window.isDestroyed()) window.webContents.send(PET_STATE_CHANNEL, state);
}
