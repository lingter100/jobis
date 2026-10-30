import assert from "node:assert/strict";
import test from "node:test";
import {assertAutomationCaller, publicAutomationState, registerAutomationIpc} from "./automation-ipc.mjs";
const origin = "https://jobis.example.test";
function fixture() {
  const frame = {url: origin + "/auto-apply/"};
  const window = {webContents: {mainFrame: frame}};
  return {window, event: {sender: window.webContents, senderFrame: frame}};
}
test("허용된 앱 최상위 화면의 인자 없는 요청만 허용", () => {
  const {window, event} = fixture();
  assert.doesNotThrow(() => assertAutomationCaller(event, window, origin, []));
  for (const url of [origin + "/", origin + "/auto-apply/evil", "https://evil.example/auto-apply/", "file:///auto-apply/"]) {
    event.senderFrame.url = url;
    assert.throws(() => assertAutomationCaller(event, window, origin, []));
  }
});
test("같은 출처라도 iframe·다른 창·추가 인자는 거부", () => {
  const {window, event} = fixture();
  assert.throws(() => assertAutomationCaller({...event, senderFrame: {...event.senderFrame}}, window, origin, []));
  assert.throws(() => assertAutomationCaller({...event, sender: {}}, window, origin, []));
  assert.throws(() => assertAutomationCaller(event, window, origin, ["path"]));
});
test("내부 자격과 세션은 공개 상태에서 제외", () => {
  const result = publicAutomationState({status: () => ({state: "ready", credential: "secret", storageState: {cookies: ["private"]}})});
  assert.deepEqual(Object.keys(result), ["state", "message", "connectionCode", "ownerId", "lastJob"]);
  assert.equal(JSON.stringify(result).includes("secret"), false);
});
test("기기 연결은 서버 로그인 확인 뒤에만 실행하고 종료 시 처리기 해제", async () => {
  const {window, event} = fixture(), handlers = new Map(); let loggedIn = false, connected = 0;
  const ipcMain = {handle: (key, fn) => handlers.set(key, fn), removeHandler: key => handlers.delete(key)};
  const stop = registerAutomationIpc({ipcMain, window, origin, getFailure: () => null,
    getAgent: () => ({status: () => ({state: "ready"}), connect: async () => connected++}),
    requireLogin: async () => {if (!loggedIn) throw new Error("LOGIN_REQUIRED");}});
  await assert.rejects(() => handlers.get("jobis:automation:connect")(event)); assert.equal(connected, 0);
  loggedIn = true; await handlers.get("jobis:automation:connect")(event); assert.equal(connected, 1);
  stop(); assert.equal(handlers.size, 0);
});
