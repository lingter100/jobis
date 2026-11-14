import { GoogleOAuthFailure } from "./google-oauth.mjs";

export const GOOGLE_OAUTH_START_CHANNEL = "jobis:auth:google:start";
export const GOOGLE_OAUTH_CANCEL_CHANNEL = "jobis:auth:google:cancel";

const PUBLIC_FAILURES = new Set([
  "DESKTOP_GOOGLE_OAUTH_NOT_CONFIGURED",
  "DESKTOP_GOOGLE_OAUTH_IN_PROGRESS",
  "DESKTOP_GOOGLE_OAUTH_CANCELLED",
  "DESKTOP_GOOGLE_OAUTH_TIMEOUT",
  "DESKTOP_GOOGLE_OAUTH_BROWSER_OPEN_FAILED",
  "DESKTOP_GOOGLE_OAUTH_CALLBACK_INVALID",
  "DESKTOP_GOOGLE_OAUTH_TOKEN_EXCHANGE_FAILED",
  "DESKTOP_GOOGLE_OAUTH_ID_TOKEN_INVALID",
  "DESKTOP_GOOGLE_OAUTH_FAILED",
]);

function authorized(event, window, origin) {
  if (!window || window.isDestroyed() || event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame) return false;
  try {
    return new URL(event.senderFrame.url).origin === origin;
  } catch {
    return false;
  }
}

export function registerGoogleOAuthIpc({ ipcMain, getWindow, controller, origin }) {
  ipcMain.handle(GOOGLE_OAUTH_START_CHANNEL, async (event) => {
    if (!authorized(event, getWindow(), origin)) {
      return { ok: false, code: "DESKTOP_GOOGLE_OAUTH_UNAVAILABLE" };
    }
    try {
      return { ok: true, credential: await controller.start() };
    } catch (error) {
      const code =
        error instanceof GoogleOAuthFailure && PUBLIC_FAILURES.has(error.code)
          ? error.code
          : "DESKTOP_GOOGLE_OAUTH_FAILED";
      return { ok: false, code };
    }
  });
  ipcMain.handle(GOOGLE_OAUTH_CANCEL_CHANNEL, (event) => {
    if (!authorized(event, getWindow(), origin)) return { cancelled: false };
    return { cancelled: controller.cancel() };
  });
  return () => {
    ipcMain.removeHandler(GOOGLE_OAUTH_START_CHANNEL);
    ipcMain.removeHandler(GOOGLE_OAUTH_CANCEL_CHANNEL);
  };
}
