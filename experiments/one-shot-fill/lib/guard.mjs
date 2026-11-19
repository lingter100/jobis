// 지원서 사이트로 나가는 요청을 막는다. 실험은 화면에 값을 넣어 보기만 하고 저장·제출은 하지 않는다.
//
// 통과시키는 것은 세 가지뿐이다.
//  - GET 요청
//  - 지금 넣고 있는 검색어 하나만 담긴 짧은 요청 (검색해서 고르는 칸의 검색)
//  - 넣으려는 값이 하나도 들어 있지 않은 아주 짧은 요청 (선택지 목록을 불러오는 조회)
// 그리팅은 검색과 목록 조회를 저장과 같은 POST로 보내기 때문에, 전부 막으면 화면이 깨진다.

const SEARCH_BODY_LIMIT = 1500;
const LOOKUP_BODY_LIMIT = 300;

/** 글자가 요청 본문에 실릴 수 있는 세 가지 모양: 그대로, JSON 문자열 안, URL 인코딩. */
function encodings(text) {
  return [text, JSON.stringify(text).slice(1, -1), encodeURIComponent(text)];
}

function bodyCarries(body, text) {
  return encodings(String(text)).some((form) => body.includes(form));
}

/**
 * 요청 하나를 어떻게 할지 정한다. 브라우저 없이 시험할 수 있게 순수 함수로 둔다.
 * @param {{method: string, url: string, body: string}} request
 * @param {{siteOrigin: string, typing: string | null, plannedValues: string[]}} state
 *   typing은 지금 넣고 있는 검색어, plannedValues는 이번에 넣으려는 모든 값이다.
 * @returns {"get" | "search" | "lookup" | "block"}
 */
export function decideRequest(request, state) {
  if (request.method === "GET") return "get";
  if (request.method !== "POST") return "block";
  const body = request.body ?? "";
  const { typing, plannedValues } = state;

  if (typing && body.length <= SEARCH_BODY_LIMIT && bodyCarries(body, typing)) {
    // 다른 칸의 값이 함께 실려 있으면 검색이 아니라 저장일 수 있다.
    // 지금 검색어의 일부인 값(한울대학교 ⊂ 한울대학교 대학원)은 다른 값으로 치지 않는다.
    const carriesOther = plannedValues.some(
      (value) => value !== typing && !typing.includes(value) && value.length >= 4 && bodyCarries(body, value),
    );
    if (!carriesOther) return "search";
  }

  const sameSite = new URL(request.url).origin === state.siteOrigin;
  const carriesAnyValue = plannedValues.some((value) => value.length >= 2 && bodyCarries(body, value));
  if (sameSite && body.length <= LOOKUP_BODY_LIMIT && !carriesAnyValue) return "lookup";

  return "block";
}

const ANALYTICS = /sentry|google|doubleclick|ingest\.|analytics|facebook|clarity|hotjar|amplitude|mixpanel|datadog/;

/**
 * 브라우저 문맥에 차단을 건다.
 * @returns 차단 기록과, 지금 넣는 검색어·넣을 값 목록을 알려 주는 손잡이
 */
export async function installGuard(context, siteOrigin) {
  const state = { siteOrigin, typing: null, plannedValues: [] };
  const log = { blocked: [], allowed: [] };

  await context.route("**/*", (route) => {
    const request = route.request();
    const url = request.url();
    const decision = decideRequest({ method: request.method(), url, body: request.postData() ?? "" }, state);
    if (decision === "get") return route.continue();
    const where = new URL(url).origin + new URL(url).pathname.slice(0, 70);
    if (decision === "block") {
      log.blocked.push(`${request.method()} ${where}`);
      return route.abort("blockedbyclient");
    }
    log.allowed.push(`${decision} ${where}`);
    return route.continue();
  });

  return {
    log,
    setPlannedValues(values) {
      state.plannedValues = values.map(String);
    },
    /** 검색어를 넣는 동안만 그 글자를 알려 둔다. 끝나면 null로 되돌린다. */
    setTyping(text) {
      state.typing = text === null ? null : String(text);
    },
    /** 방문 통계가 아닌데 막힌 요청. 0이어야 화면이 깨지지 않고, 여기 걸린 것은 저장 시도일 수 있다. */
    blockedSiteRequests() {
      return [...new Set(log.blocked.filter((entry) => !ANALYTICS.test(entry)))];
    },
  };
}
