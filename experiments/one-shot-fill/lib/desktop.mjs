// PC 앱(apps/desktop)에서 빌려 쓰는 것을 이 파일 한 곳에서만 가져온다.
// 실험 코드의 나머지는 앱 내부 파일을 직접 import하지 않는다. 앱 쪽 이름이 바뀌면 여기만 고친다.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";

const desktopRoot = path.resolve(import.meta.dirname, "../../../apps/desktop");
const requireFromDesktop = createRequire(pathToFileURL(path.join(desktopRoot, "package.json")));
const loadSource = (name) => import(pathToFileURL(path.join(desktopRoot, "src", name)).href);

export const { chromium } = requireFromDesktop("playwright");

/** 화면을 읽어 칸 목록과 조작 손잡이를 돌려준다. */
export const { captureGenericActionPage } = await loadSource("generic-action-observer.mjs");
/** 고르는 칸과 검색해서 고르는 칸에 값을 넣는다. 법인 표기만 다른 회사 이름도 맞춘다. */
export const { selectGenericCombobox } = await loadSource("generic-combobox.mjs");
/** 년·월·일 조각으로 나뉜 날짜 칸. */
export const { fillDateSegments, normalizeDateText } = await loadSource("generic-date-segments.mjs");
/** 달력 단추로만 받는 날짜 칸. */
export const { pickCalendarTriggerDate } = await loadSource("generic-calendar-trigger.mjs");
/** 주소 찾기 팝업으로만 받는 주소 칸. */
export const { pickAddressFromSearch } = await loadSource("generic-address-search.mjs");
export const { genericCorporateNameEquals } = await loadSource("generic-option-alias.mjs");

/** 시험용 크롬 실행 파일. 환경 변수, 앱에 묶인 브라우저, Playwright 기본값 순으로 찾는다. */
export function browserExecutable() {
  if (process.env.JOBIS_TEST_BROWSER) return process.env.JOBIS_TEST_BROWSER;
  const bundled = path.join(desktopRoot, "browser/chromium-1248/chrome-win64/chrome.exe");
  return existsSync(bundled) ? bundled : undefined;
}
