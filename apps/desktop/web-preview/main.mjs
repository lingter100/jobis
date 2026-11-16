import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, screen, session, shell, Tray } from "electron";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isApiPath, isExternalWebUrl, staticFile } from "./static-files.mjs";
import {
  GOOGLE_DESKTOP_CLIENT_ID,
  GOOGLE_DESKTOP_CLIENT_SECRET,
  PRODUCT_NAME,
  WEB_ORIGIN,
} from "./settings.mjs";
import { isReleasePath } from "./release-path.mjs";
import { startAutomationHost } from "./automation-host.mjs";
import { createSessionBootstrap } from "./session-bootstrap.mjs";
import { createGoogleOAuthController } from "./google-oauth.mjs";
import { registerGoogleOAuthIpc } from "./google-oauth-ipc.mjs";
import { createPetController, PET_SIZES, recoverPetBounds } from "./pet-window.mjs";
import { broadcastPetState, registerPetIpc } from "./pet-ipc.mjs";

app.setName(PRODUCT_NAME);
const smoke = process.argv.includes("--jobis-web-smoke");
const googleOAuthCheck = process.argv.includes("--jobis-google-oauth-check");
// 기존 PC 연결 앱·일반 브라우저의 로그인 상태와 별도로 보관한다.
app.setPath(
  "userData",
  join(
    app.getPath("appData"),
    googleOAuthCheck
      ? "Jobis-Web-Preview-Google-OAuth-Check"
      : smoke
        ? "Jobis-Web-Preview-Smoke"
        : "Jobis-Web-Preview-219",
  ),
);
// 네이티브 검증만 격리된 임시 경로를 쓴다. 기존 사용자 로그인 폴더를 열지 않는다.
const testPath = process.argv.find(arg => arg.startsWith("--jobis-test-user-data="))?.split("=").slice(1).join("=");
if (testPath) {
  const path = resolve(testPath), base = resolve(app.getPath("temp")) + sep;
  if (!path.toLowerCase().startsWith(base.toLowerCase()) || !path.includes("jobis-native-174-"))
    throw new Error("PC_TEST_PATH_REJECTED");
  app.setPath("userData", path);
}
let window;
// 바탕화면 구석에 떠서 자동 입력 진행 상황을 움직임으로 알리는 작은 창 (다람쥐).
let pet, petControl, unregisterPetIpc, tray, leaving = false;
// 작업 표시줄 알림 영역 아이콘 (apps/web/src/app/icon.png을 32px로 줄인 것)
const TRAY_ICON = "data:image/png;base64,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";
// 시험 실행(테스트 사용자 데이터)에서도 --jobis-pet을 주면 다람쥐를 띄운다. 말풍선·입력 흐름 시험에 쓴다.
const petWanted = process.argv.includes("--jobis-pet") || (!testPath && !smoke);
let automation, googleOAuth, unregisterGoogleOAuthIpc, quitting = false;
// 다람쥐 말풍선용 확인 필요 목록(작업 번호, 사이트 칸 이름·종류·선택지, 필수 여부). 입력값·원문 자료는 담지 않는다.
let needsInputSummary = null;
const summarizeNeedsInput = value => value && Array.isArray(value.items) && (value.items.length || value.recalled || value.skipped) ?
  {jobId: value.jobId, items: value.items.filter(item => item.kind !== "file").map(item => ({fieldKey: String(item.fieldKey), label: String(item.label ?? "").slice(0, 60),
    required: !!item.required, kind: item.kind === "select" ? "select" : "text", options: (item.options ?? []).slice(0, 60).map(option => String(option).slice(0, 80)),
    ...(["date", "month"].includes(item.inputType) ? {inputType: item.inputType} : {}),
    // 무엇을 묻는지 알 수 있게 칸의 묶음 이름·입력 형식·묻는 이유도 넘긴다(사이트 화면 글자와 칸 제약만, 원문 자료 없음).
    ...(typeof item.context === "string" && item.context ? {context: item.context.slice(0, 80)} : {}),
    ...(typeof item.hint === "string" && item.hint ? {hint: item.hint.slice(0, 200)} : {}),
    ...(["ambiguous", "missing"].includes(item.reason) ? {reason: item.reason} : {}),
    // 이 칸에 사용자의 답을 넣어 본 횟수. 말풍선이 넣지 못한 칸만 다시 묻게 한다.
    ...(Number.isInteger(item.tried) && item.tried > 0 ? {tried: item.tried} : {})})),
    ...(value.recalled ? {recalled: {labels: value.recalled.labels.map(label => String(label).slice(0, 60)).slice(0, 10), at: Number(value.recalled.at) || 0}} : {}),
    ...(value.skipped ? {skipped: {labels: value.skipped.labels.map(label => String(label).slice(0, 60)).slice(0, 10), at: Number(value.skipped.at) || 0}} : {})} : null;
const sendNeedsInput = () => { if (pet && !pet.isDestroyed()) pet.webContents.send("jobis:pet:needs-input", needsInputSummary); };
ipcMain.on("jobis:pet:needs-input-ready", event => { if (pet && !pet.isDestroyed() && event.sender === pet.webContents) sendNeedsInput(); });
// 다람쥐 말풍선에서 입력한 값. 다람쥐 창에서 온 요청만 받고, 현재 확인 필요 목록의 칸만 실행기에 넘긴다.
ipcMain.handle("jobis:pet:provide-input", async (event, request) => {
  if (!pet || pet.isDestroyed() || event.sender !== pet.webContents || event.senderFrame !== pet.webContents.mainFrame || !automation?.provideInput)
    throw new Error("PC_IPC_REJECTED");
  if (!request || typeof request !== "object" || Object.keys(request).sort().join(",") !== "jobId,values" || !Array.isArray(request.values))
    throw new Error("PC_IPC_REJECTED");
  return automation.provideInput({jobId: String(request.jobId), values: request.values.map(row => ({fieldKey: String(row?.fieldKey ?? ""), text: String(row?.text ?? "")}))});
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    window?.show();
    window?.focus();
    // 다람쥐는 여기서 다시 꺼내지 않는다. 숨김은 저장되는 설정이라 앱을 다시 실행해도 따른다.
  });
  app
    .whenReady()
    .then(async () => {
      const webRoot = join(app.getAppPath(), "web");
      const webSession = session.fromPartition(
        smoke ? "web-preview-smoke" : "persist:web-preview",
      );
      const ensureSession = createSessionBootstrap(webSession, WEB_ORIGIN);
      webSession.setPermissionRequestHandler(
        (_contents, _permission, callback) => callback(false),
      );
      webSession.setPermissionCheckHandler(() => false);
      // 정적 웹만 패키지에서 제공한다. API·외부 자산은 정상 TLS/쿠키 경로를 사용한다.
      // 보안 검사를 끄거나 로컬 HTTP 포트를 여는 방식은 사용하지 않는다.
      webSession.protocol.handle("https", async (request) => {
        const url = new URL(request.url);
        if (
          url.origin !== WEB_ORIGIN ||
          isApiPath(url.pathname) ||
          isReleasePath(url.pathname)
        ) {
          if (url.origin === WEB_ORIGIN && isApiPath(url.pathname)) await ensureSession();
          return webSession.fetch(request, {
            bypassCustomProtocolHandlers: true,
          });
        }
        if (!["GET", "HEAD"].includes(request.method))
          return new Response(null, { status: 405 });
        const file = await staticFile(webRoot, url.pathname);
        if (!file) return new Response("Not found", { status: 404 });
        const response = await net.fetch(pathToFileURL(file.path).href);
        return new Response(request.method === "HEAD" ? null : response.body, {
          headers: {
            "Content-Type": file.contentType,
            "X-Content-Type-Options": "nosniff",
            "X-Jobis-Web-Source": "packaged",
          },
        });
      });
      window = new BrowserWindow({
        width: 1440,
        height: 960,
        minWidth: 980,
        minHeight: 680,
        title: PRODUCT_NAME,
        // 창 제목 표시줄·작업 표시줄 아이콘. 지정하지 않으면 Electron 기본 아이콘이 나온다.
        icon: join(webRoot, "brand", "jobis-app-icon.png"),
        show: !smoke && !testPath && !googleOAuthCheck,
        backgroundColor: "#fbfaf7",
        autoHideMenuBar: true,
        webPreferences: {
          preload: join(app.getAppPath(), "preload.cjs"),
          session: webSession,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
        },
      });
      googleOAuth = createGoogleOAuthController({
        clientId: GOOGLE_DESKTOP_CLIENT_ID,
        clientSecret: GOOGLE_DESKTOP_CLIENT_SECRET,
        openExternal: (url) => shell.openExternal(url),
      });
      unregisterGoogleOAuthIpc = registerGoogleOAuthIpc({
        ipcMain,
        getWindow: () => window,
        controller: googleOAuth,
        origin: WEB_ORIGIN,
      });
      window.webContents.setWindowOpenHandler(({ url }) => {
        if (!smoke && isExternalWebUrl(url)) void shell.openExternal(url);
        return { action: "deny" };
      });
      window.webContents.on("will-navigate", (event, url) => {
        if (new URL(url).origin !== WEB_ORIGIN) {
          event.preventDefault();
          if (!smoke && isExternalWebUrl(url)) void shell.openExternal(url);
        }
      });
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: "탐색",
            submenu: [
              {
                label: "홈",
                click: () => void window.loadURL(WEB_ORIGIN + "/"),
              },
              {
                label: "뒤로",
                accelerator: "Alt+Left",
                click: () => {
                  if (window.webContents.navigationHistory.canGoBack())
                    window.webContents.navigationHistory.goBack();
                },
              },
              {
                label: "앞으로",
                accelerator: "Alt+Right",
                click: () => {
                  if (window.webContents.navigationHistory.canGoForward())
                    window.webContents.navigationHistory.goForward();
                },
              },
              { role: "reload", label: "새로고침" },
              { role: "quit", label: "종료" },
            ],
          },
          {
            label: "편집",
            submenu: [
              { role: "undo" },
              { role: "redo" },
              { type: "separator" },
              { role: "cut" },
              { role: "copy" },
              { role: "paste" },
              { role: "selectAll" },
            ],
          },
          {
            label: "보기",
            submenu: [
              { role: "resetZoom" },
              { role: "zoomIn" },
              { role: "zoomOut" },
              { role: "togglefullscreen" },
            ],
          },
        ]),
      );
      if (googleOAuthCheck) {
        try {
          await googleOAuth.start();
          await dialog.showMessageBox({
            type: "info",
            title: "Jobis Google OAuth 점검",
            message: "Google OAuth가 PC 앱으로 정상 복귀했습니다.",
            detail:
              "시스템 브라우저 인증, loopback 콜백, state·PKCE·nonce·audience 검증을 통과했습니다. 토큰은 표시하거나 저장하지 않았습니다.",
          });
          app.quit();
        } catch (error) {
          await dialog.showMessageBox({
            type: "error",
            title: "Jobis Google OAuth 점검",
            message: "Google OAuth 점검을 완료하지 못했습니다.",
            detail:
              typeof error?.code === "string"
                ? error.code
                : "DESKTOP_GOOGLE_OAUTH_FAILED",
          });
          app.exit(1);
        }
        return;
      }
      if (!smoke) automation = await startAutomationHost(window, webSession, ensureSession, {
        onNeedsInput: value => {
          const next = summarizeNeedsInput(value);
          if (JSON.stringify(next) === JSON.stringify(needsInputSummary)) return;
          needsInputSummary = next;sendNeedsInput();
          // 입력 칸은 전체 보기에만 들어간다. 숨겼거나 작게 접어 둔 비스람쥐도 펴서 보여 준다.
          if (next && petControl && petControl.state().mode !== "full") petControl.setMode("full");
          petControl?.setAsking(!!next);
        },
      });
      await window.loadURL(WEB_ORIGIN + "/");
      if (petWanted) {
        pet = new BrowserWindow({
          ...PET_SIZES.full,
          frame: false, transparent: true, hasShadow: false,
          resizable: false, maximizable: false, minimizable: false,
          fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
          show: false, title: "Jobis 비스람쥐",
          webPreferences: {
            preload: join(app.getAppPath(), "preload.cjs"),
            session: webSession,
            nodeIntegration: false, contextIsolation: true,
            sandbox: true, webSecurity: true,
          },
        });
        pet.setAlwaysOnTop(true, "floating");
        // 표시 방식(전체·작게·숨김)과 끌어 옮긴 자리는 앱을 다시 켜도 이어진다.
        petControl = createPetController({
          window: pet,
          file: join(app.getPath("userData"), "pet-window.json"),
          workAreas: () =>
            [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map((display) => display.workArea),
          onChange: (state) => {
            trayMenu();
            broadcastPetState([window, pet], state);
          },
        });
        petControl.place();
        const settlePet = (includeEdge = false) => {
          if (pet.isDestroyed() || petControl.state().mode === "hidden") return;
          const bounds = pet.getBounds();
          const { workArea } = screen.getDisplayMatching(bounds);
          const recovered = recoverPetBounds(bounds, workArea, includeEdge);
          if (bounds.x === recovered.x && bounds.y === recovered.y) {
            petControl.rememberPosition();
            return;
          }

          const mode = petControl.state().mode;
          const inward = (position, previous, start, end) =>
            Math.max(start, Math.min(end, position + Math.sign(position - previous) * 8));
          const overshoot = {
            ...recovered,
            x: inward(recovered.x, bounds.x, workArea.x, workArea.x + workArea.width - bounds.width),
            y: inward(recovered.y, bounds.y, workArea.y, workArea.y + workArea.height - bounds.height),
          };

          pet.setBounds(overshoot);
          setTimeout(() => {
            if (pet.isDestroyed() || petControl.state().mode !== mode) return;
            const current = pet.getBounds();
            // 사용자가 다시 옮겼거나 창 크기가 바뀌면 이전 반동을 끝낸다.
            if (current.x !== overshoot.x || current.y !== overshoot.y ||
                current.width !== overshoot.width || current.height !== overshoot.height) return;
            pet.setBounds(recovered);
            petControl.rememberPosition();
          }, 90);
        };
        unregisterPetIpc = registerPetIpc({
          ipcMain,
          getWindows: () => [window, pet],
          controller: petControl,
          finishMiniMove: () => settlePet(true),
          moveMini: (offset) => {
            const cursor = screen.getCursorScreenPoint();
            const { workArea } = screen.getDisplayNearestPoint(cursor);
            const { width, height } = pet.getBounds();
            const x = Math.min(Math.max(cursor.x - offset.x, workArea.x), workArea.x + workArea.width - width);
            const y = Math.min(Math.max(cursor.y - offset.y, workArea.y), workArea.y + workArea.height - height);
            pet.setPosition(Math.round(x), Math.round(y));
          },
          origin: WEB_ORIGIN,
        });
        // 말풍선·열기 단추는 새 창 대신 본 창을 앞으로 가져와 그 화면으로 보낸다.
        pet.webContents.setWindowOpenHandler(({ url }) => {
          const target = new URL(url);
          // 숨기기 요청. 창은 살려 두고 알림 영역 아이콘이나 설정 화면에서 다시 꺼낸다.
          if (target.origin === WEB_ORIGIN && target.pathname.startsWith("/pet"))
            petControl.setMode("hidden");
          else if (target.origin === WEB_ORIGIN && window && !window.isDestroyed()) {
            window.show();
            if (window.isMinimized()) window.restore();
            window.focus();
            void window.loadURL(url);
          }
          return { action: "deny" };
        });
        pet.webContents.on("will-navigate", (event) => event.preventDefault());
        pet.once("ready-to-show", () => petControl.apply());
        pet.on("moved", () => settlePet());
        // 화면 구성이 바뀌어 기억한 자리가 사라지면 보이는 곳으로 다시 놓는다.
        for (const change of ["display-removed", "display-metrics-changed"])
          screen.on(change, () => petControl.place());
        // 본 창을 닫아도 다람쥐가 떠 있는 동안은 숨기기만 한다. 다람쥐까지 닫으면 끝낸다.
        // 창을 닫아도 앱은 알림 영역에 남는다. 본 창과 다람쥐 모두 숨기기만 하고, 끝내기는 알림 영역 메뉴에서 한다.
        const showMain = () => {
          window.show();
          if (window.isMinimized()) window.restore();
          window.focus();
        };
        const trayMenu = () => {
          const { mode, shown } = petControl.state();
          tray?.setContextMenu(
            Menu.buildFromTemplate([
              { label: "Jobis 열기", click: showMain },
              {
                label: "비스람쥐 보이기",
                type: "checkbox",
                checked: mode !== "hidden",
                click: (item) => petControl.setMode(item.checked ? shown : "hidden"),
              },
              {
                label: "비스람쥐 작게 보기",
                type: "checkbox",
                checked: shown === "mini",
                enabled: mode !== "hidden",
                click: (item) => petControl.setMode(item.checked ? "mini" : "full"),
              },
              { label: "비스람쥐 자리 되돌리기", click: () => petControl.resetPosition() },
              { type: "separator" },
              { label: "종료", click: () => app.quit() },
            ]),
          );
        };
        tray = new Tray(nativeImage.createFromDataURL(TRAY_ICON));
        tray.setToolTip("Jobis");
        tray.on("click", () => {
          const { mode, shown } = petControl.state();
          if (mode === "hidden") petControl.setMode(shown);
          else showMain();
        });
        tray.on("double-click", showMain);
        window.on("close", (event) => {
          if (leaving) return;
          event.preventDefault();
          window.hide();
        });
        // 다람쥐 창을 닫는 것도 숨김으로 기록해 메뉴·설정 화면과 어긋나지 않게 한다.
        pet.on("close", (event) => {
          if (leaving) return;
          event.preventDefault();
          petControl.setMode("hidden");
        });
        trayMenu();
        // 비스람쥐 창이 준비되기 전에 확인 필요 항목이 먼저 왔으면 펴 둔다.
        if (needsInputSummary && petControl.state().mode !== "full") petControl.setMode("full");
        petControl.setAsking(!!needsInputSummary);
        void pet.loadURL(WEB_ORIGIN + "/pet/");
      }
    })
    .catch((error) => {
      console.error("WEB_PREVIEW_START_FAILED", error.message);
      app.exit(1);
    });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    leaving = true;
    googleOAuth?.cancel();
    unregisterGoogleOAuthIpc?.();
    unregisterGoogleOAuthIpc = undefined;
    unregisterPetIpc?.();
    unregisterPetIpc = undefined;
  });
  app.on("before-quit", event => {
    if (quitting || !automation) return;
    event.preventDefault(); quitting = true;
    void automation.stop().finally(() => app.quit());
  });
}
