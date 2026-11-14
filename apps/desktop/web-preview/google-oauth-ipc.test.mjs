import assert from "node:assert/strict";
import test from "node:test";

import { GoogleOAuthFailure } from "./google-oauth.mjs";
import {
  GOOGLE_OAUTH_CANCEL_CHANNEL,
  GOOGLE_OAUTH_START_CHANNEL,
  registerGoogleOAuthIpc,
} from "./google-oauth-ipc.mjs";

function fixture() {
  const handlers = new Map();
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: (channel) => handlers.delete(channel),
  };
  const webContents = { mainFrame: { url: "https://jobis.example/auth/" } };
  const window = { isDestroyed: () => false, webContents };
  return { handlers, ipcMain, webContents, window };
}

test("Google OAuth IPC returns only the credential to the Jobis main frame", async () => {
  const { handlers, ipcMain, webContents, window } = fixture();
  const controller = { start: async () => "signed.id.token", cancel: () => true };
  const cleanup = registerGoogleOAuthIpc({
    ipcMain,
    getWindow: () => window,
    controller,
    origin: "https://jobis.example",
  });
  const event = { sender: webContents, senderFrame: webContents.mainFrame };
  assert.deepEqual(await handlers.get(GOOGLE_OAUTH_START_CHANNEL)(event), {
    ok: true,
    credential: "signed.id.token",
  });
  assert.deepEqual(handlers.get(GOOGLE_OAUTH_CANCEL_CHANNEL)(event), { cancelled: true });
  cleanup();
  assert.equal(handlers.size, 0);
});

test("Google OAuth IPC rejects other senders and exposes stable failure codes only", async () => {
  const { handlers, ipcMain, webContents, window } = fixture();
  const controller = {
    start: async () => {
      throw new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_TIMEOUT");
    },
    cancel: () => true,
  };
  registerGoogleOAuthIpc({
    ipcMain,
    getWindow: () => window,
    controller,
    origin: "https://jobis.example",
  });
  const valid = { sender: webContents, senderFrame: webContents.mainFrame };
  assert.deepEqual(await handlers.get(GOOGLE_OAUTH_START_CHANNEL)(valid), {
    ok: false,
    code: "DESKTOP_GOOGLE_OAUTH_TIMEOUT",
  });
  const otherOrigin = {
    sender: webContents,
    senderFrame: { url: "https://accounts.google.com/" },
  };
  assert.deepEqual(await handlers.get(GOOGLE_OAUTH_START_CHANNEL)(otherOrigin), {
    ok: false,
    code: "DESKTOP_GOOGLE_OAUTH_UNAVAILABLE",
  });
  const otherSender = {
    sender: {},
    senderFrame: { url: "https://jobis.example/auth/" },
  };
  assert.deepEqual(handlers.get(GOOGLE_OAUTH_CANCEL_CHANNEL)(otherSender), {
    cancelled: false,
  });
  const sameOriginChild = {
    sender: webContents,
    senderFrame: { url: "https://jobis.example/auth/" },
  };
  assert.deepEqual(await handlers.get(GOOGLE_OAUTH_START_CHANNEL)(sameOriginChild), {
    ok: false,
    code: "DESKTOP_GOOGLE_OAUTH_UNAVAILABLE",
  });
  assert.deepEqual(handlers.get(GOOGLE_OAUTH_CANCEL_CHANNEL)(sameOriginChild), { cancelled: false });
});
