import { chromium } from "playwright";
import { attachQuestionBridge } from "./local-question-bridge.ts";

// 설치형 앱 전체 기능에 앞선 문항 조회 전용 PC 실행 진입점. 세션을 디스크에 쓰지 않는다.
const raw = process.argv[2] || "https://k15b103.p.ssafy.io:28443/application-forms/";
const url = new URL(raw);
if (url.origin !== "https://k15b103.p.ssafy.io:28443"
    || url.username || url.password || url.pathname !== "/application-forms/") throw new Error("JOBIS_URL_NOT_ALLOWED");
const browser = await chromium.launch({ headless: false });
const webContext = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block", locale: "ko-KR" });
const siteContext = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block", locale: "ko-KR" });
// 자동 수집이 호출하는 것은 lg-questions.ts의 조회 API 두 개뿐이다.
// 로그인은 별도 사이트 탭에서 사용자가 직접 수행한다. 지원서 작성/동의 페이지로 자동 이동하지 않는다.
siteContext.on("page", p => p.on("download", d => { void d.cancel(); }));
const web = await webContext.newPage();
await attachQuestionBridge(web, siteContext, url.origin);
web.on("close", () => { void browser.close(); });
await web.goto(url.href);
console.log("Jobis 문항 연결 창을 열었습니다. 창을 닫으면 사이트 로그인 세션도 삭제됩니다.");
