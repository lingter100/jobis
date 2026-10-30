import { app, BrowserWindow, Menu, net, session, shell } from "electron";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isApiPath, isExternalWebUrl, staticFile } from "./static-files.mjs";
import { PRODUCT_NAME, WEB_ORIGIN } from "./settings.mjs";
import { isReleasePath } from "./release-path.mjs";
import { startAutomationHost } from "./automation-host.mjs";
import { createSessionBootstrap } from "./session-bootstrap.mjs";

app.setName(PRODUCT_NAME);
const smoke = process.argv.includes("--jobis-web-smoke");
// 기존 PC 연결 앱·일반 브라우저의 로그인 상태와 별도로 보관한다.
app.setPath(
  "userData",
  join(
    app.getPath("appData"),
    smoke ? "Jobis-Web-Preview-Smoke" : "Jobis-Web-Preview-219",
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
let automation, quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    window?.show();
    window?.focus();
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
        show: !smoke && !testPath,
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
      if (!smoke) automation = await startAutomationHost(window, webSession, ensureSession);
      await window.loadURL(WEB_ORIGIN + "/");
    })
    .catch((error) => {
      console.error("WEB_PREVIEW_START_FAILED", error.message);
      app.exit(1);
    });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", event => {
    if (quitting || !automation) return;
    event.preventDefault(); quitting = true;
    void automation.stop().finally(() => app.quit());
  });
}
