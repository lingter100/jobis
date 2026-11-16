import assert from "node:assert/strict";
import test from "node:test";

import {
  broadcastPetState,
  PET_GET_CHANNEL,
  PET_HIT_CHANNEL,
  PET_MOVE_CHANNEL,
  PET_RESET_POSITION_CHANNEL,
  PET_SET_MODE_CHANNEL,
  PET_STATE_CHANNEL,
  registerPetIpc,
} from "./pet-ipc.mjs";

const ORIGIN = "https://jobis.example";

function fixture() {
  const handlers = new Map();
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: (channel) => handlers.delete(channel),
  };
  const sent = [];
  const make = (name) => {
    const webContents = { send: (channel, state) => sent.push([name, channel, state]) };
    return { isDestroyed: () => false, getBounds: () => ({ width: 280, height: 270 }), webContents, setIgnoreMouseEvents: (...args) => sent.push([name, ...args]) };
  };
  const main = make("main");
  const pet = make("pet");
  const calls = [];
  const controller = {
    state: () => ({ mode: "full", shown: "full" }),
    rememberPosition: () => calls.push(["remember"]),
    setMode: (mode) => {
      calls.push(["setMode", mode]);
      return { mode, shown: "mini" };
    },
    resetPosition: () => {
      calls.push(["resetPosition"]);
      return { mode: "full", shown: "full" };
    },
  };
  const cleanup = registerPetIpc({ ipcMain, getWindows: () => [main, pet], controller, origin: ORIGIN, moveMini: (offset) => calls.push(["move", offset]) });
  return { handlers, main, pet, calls, sent, cleanup, controller };
}

test("pet IPC serves the main window and the pet window", () => {
  const { handlers, main, pet, calls, cleanup } = fixture();
  const fromMain = { sender: main.webContents, senderFrame: { url: ORIGIN + "/account/" } };
  const fromPet = { sender: pet.webContents, senderFrame: { url: ORIGIN + "/pet/" } };
  assert.deepEqual(handlers.get(PET_GET_CHANNEL)(fromMain), { mode: "full", shown: "full" });
  assert.deepEqual(handlers.get(PET_SET_MODE_CHANNEL)(fromPet, "mini"), { mode: "mini", shown: "mini" });
  assert.deepEqual(handlers.get(PET_RESET_POSITION_CHANNEL)(fromMain), { mode: "full", shown: "full" });
  assert.deepEqual(calls, [["setMode", "mini"], ["resetPosition"]]);
  cleanup();
  assert.equal(handlers.size, 0);
});

test("pet IPC ignores other senders and other origins", () => {
  const { handlers, main, calls } = fixture();
  const otherSender = { sender: {}, senderFrame: { url: ORIGIN + "/account/" } };
  const otherOrigin = { sender: main.webContents, senderFrame: { url: "https://example.org/" } };
  const noFrame = { sender: main.webContents, senderFrame: null };
  for (const event of [otherSender, otherOrigin, noFrame]) {
    assert.equal(handlers.get(PET_GET_CHANNEL)(event), null);
    assert.equal(handlers.get(PET_SET_MODE_CHANNEL)(event, "hidden"), null);
    assert.equal(handlers.get(PET_RESET_POSITION_CHANNEL)(event), null);
  }
  assert.deepEqual(calls, []);
});

test("pet state reaches every living window", () => {
  const { main, pet, sent } = fixture();
  const state = { mode: "mini", shown: "mini" };
  broadcastPetState([main, { ...pet, isDestroyed: () => true }, undefined], state);
  assert.deepEqual(sent, [["main", PET_STATE_CHANNEL, state]]);
});

test("only the visible pet window can move and save its position", () => {
  const { handlers, main, pet, calls, controller } = fixture();
  const fromPet = { sender: pet.webContents, senderFrame: { url: ORIGIN + "/pet/" } };
  const move = handlers.get(PET_MOVE_CHANNEL);
  const offset = { x: 22, y: 42 };
  controller.state = () => ({ mode: "hidden", shown: "full" });
  move(fromPet, offset);
  controller.state = () => ({ mode: "mini", shown: "mini" });
  move({ ...fromPet, sender: main.webContents }, offset);
  move(fromPet, { x: -1, y: 42 });
  move(fromPet, offset);
  move(fromPet, null);
  controller.state = () => ({ mode: "full", shown: "full" });
  move(fromPet, { x: 220, y: 242 });
  assert.deepEqual(calls, [["move", offset], ["remember"], ["move", { x: 220, y: 242 }]]);
});

test("only the pet renderer can switch transparent areas to click-through", () => {
  const { handlers, main, pet, sent } = fixture();
  const event = { sender: pet.webContents, senderFrame: { url: ORIGIN + "/pet/" } };
  const hit = handlers.get(PET_HIT_CHANNEL);
  hit({ ...event, sender: main.webContents }, false);
  hit(event, "false");
  hit(event, false);
  hit(event, true);
  assert.deepEqual(sent, [["pet", true, { forward: true }], ["pet", false, { forward: true }]]);
});