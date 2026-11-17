const origin = "https://www.hanwhain.com";
const api = "https://hwadm.hanwhain.com";
const providers = {
  NAVER: {
    entry: "https://nid.naver.com/oauth2.0/authorize",
    origins: ["https://nid.naver.com"],
  },
  GOOGLE: {
    entry: "https://accounts.google.com/o/oauth2/v2/auth",
    origins: ["https://accounts.google.com"],
  },
  KAKAO: {
    entry: "https://kauth.kakao.com/oauth/authorize",
    origins: ["https://kauth.kakao.com", "https://accounts.kakao.com"],
  },
};
const providerOrigins = new Set(
  Object.values(providers).flatMap((p) => p.origins),
);
const callbackPaths = new Set([
  "/login/oauthCallback",
  "/portal/login/oauthCallback",
]);
const reads = new Set(["GET", "HEAD", "OPTIONS"]);

function parsed(value) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443")
  )
    throw Error("PC_INPUT_ORIGIN_CHANGED");
  return url;
}

function uniqueQuery(url) {
  return (
    new Set(url.searchParams.keys()).size ===
    [...url.searchParams.keys()].length
  );
}

/** 한화인 공식 authorize 응답에서 확인한 콜백만 인정한다. state는 메모리에서만 비교한다. */
function authorization(url) {
  if (
    !uniqueQuery(url) ||
    url.hash ||
    url.searchParams.get("response_type") !== "code" ||
    !url.searchParams.get("client_id") ||
    !url.searchParams.get("state") ||
    url.searchParams.get("state").length > 2048
  )
    return null;
  for (const [provider, policy] of Object.entries(providers)) {
    if (
      url.origin + url.pathname !== policy.entry ||
      url.searchParams.get("redirect_uri") !==
        origin + "/login/oauthCallback?type=" + provider
    )
      continue;
    const keys = [
      "response_type",
      "client_id",
      "redirect_uri",
      "state",
      ...(provider === "GOOGLE" ? ["scope", "access_type", "prompt"] : []),
    ];
    if ([...url.searchParams.keys()].some((key) => !keys.includes(key)))
      return null;
    if (
      provider === "GOOGLE" &&
      (url.searchParams.get("scope") !== "openid email profile" ||
        url.searchParams.get("access_type") !== "offline" ||
        url.searchParams.get("prompt") !== "consent")
    )
      return null;
    return { provider, state: url.searchParams.get("state"), policy };
  }
  return null;
}

/** 작업/재조회 창에는 설치하지 않는다. 인증 제공자의 상태는 보호 저장소에 전달하지 않는다. */
export function createHanwhaLoginFlow(expected, now = () => Date.now()) {
  if (expected !== origin) return null;
  let root,
    flow,
    disposed = false;
  const popups = new Set();
  const active = () =>
    !disposed && flow && now() - flow.startedAt < 10 * 60_000 ? flow : null;
  const callbackAllowed = (url) => {
    const current = active();
    return (
      !!current &&
      url.origin === origin &&
      callbackPaths.has(url.pathname) &&
      !url.hash &&
      uniqueQuery(url) &&
      url.searchParams.get("type") === current.provider &&
      url.searchParams.get("state") === current.state &&
      [...url.searchParams.keys()].every((k) =>
        ["type", "state", "code", "error", "error_description"].includes(k),
      ) &&
      !!(url.searchParams.get("code") || url.searchParams.get("error"))
    );
  };
  const navigationAllowed = (value) => {
    try {
      if (disposed) return false;
      const url = parsed(value);
      if (url.origin === origin)
        return !callbackPaths.has(url.pathname) || callbackAllowed(url);
      if (
        Object.values(providers).some(
          (p) => p.entry === url.origin + url.pathname,
        )
      ) {
        const candidate = authorization(url),
          current = active();
        return (
          !!candidate &&
          !!current &&
          candidate.provider === current.provider &&
          candidate.state === current.state
        );
      }
      return active()?.policy.origins.includes(url.origin) ?? false;
    } catch {
      return false;
    }
  };
  const owned = (page) => page === root || popups.has(page);
  return {
    bind(page) {
      root = page;
    },
    navigationAllowed,
    /** undefined는 기존 회사 API/정적 자원 정책에 맡긴다는 뜻이다. 인증 본문은 읽지 않는다. */
    requestAllowed(request) {
      try {
        if (disposed) return false;
        const target = parsed(request.url());
        let frame;
        try {
          frame = request.frame();
        } catch {
          /* 첫 팝업 GET의 Frame은 guard가 확인한다. */
        }
        if (frame && !owned(frame.page())) return false;
        const page = frame?.page(),
          source = frame ? new URL(frame.url()) : null;
        const main = page && frame === page.mainFrame();
        if (
          source?.origin === origin &&
          callbackPaths.has(source.pathname) &&
          !callbackAllowed(source)
        )
          return false;
        if (request.isNavigationRequest()) {
          if (target.origin === origin) {
            if (!reads.has(request.method())) return false;
            return navigationAllowed(target.href);
          }
          const candidate =
            request.method() === "GET" ? authorization(target) : null;
          if (
            Object.values(providers).some(
              (p) => p.entry === target.origin + target.pathname,
            ) &&
            !candidate
          )
            return false;
          // 첫 팝업 GET은 Frame이 아직 없다. redirect guard가 실제 opener를 확인한 뒤 전송한다.
          if (
            candidate &&
            (!frame ||
              (main &&
                source?.origin === origin &&
                source.pathname === "/portal/login/login"))
          ) {
            flow = { ...candidate, startedAt: now() };
          }
          if (!navigationAllowed(target.href)) return false;
          if (request.method() === "GET") return true;
          return (
            !!page &&
            active()?.policy.origins.includes(source?.origin) &&
            ["POST", "HEAD", "OPTIONS"].includes(request.method())
          );
        }
        if (
          providerOrigins.has(target.origin) ||
          providerOrigins.has(source?.origin)
        ) {
          if (
            !providerOrigins.has(target.origin) &&
            reads.has(request.method())
          )
            return undefined;
          return (
            !!page &&
            !!active()?.policy.origins.includes(source?.origin) &&
            !!active()?.policy.origins.includes(target.origin) &&
            ["GET", "HEAD", "OPTIONS", "POST"].includes(request.method())
          );
        }
        if (
          target.origin === api &&
          /^\/new-backend\/portal\/api\/oauth2\/callbacks\//.test(
            target.pathname,
          )
        ) {
          const current = active();
          return (
            !!main &&
            !!source &&
            callbackAllowed(source) &&
            request.method() === "GET" &&
            target.pathname ===
              "/new-backend/portal/api/oauth2/callbacks/" +
                current.provider.toLowerCase() &&
            uniqueQuery(target) &&
            [...target.searchParams.keys()].every((k) =>
              ["code", "state"].includes(k),
            ) &&
            target.searchParams.get("state") === current.state &&
            target.searchParams.get("code") === source.searchParams.get("code")
          );
        }
        return undefined;
      } catch {
        return false;
      }
    },
    /** 별도 창은 실제 로그인 창이 연 한 개만 유지한다. 다운로드·대화상자 처리는 호출자가 붙인다. */
    async adoptPopup(popup, guard) {
      try {
        if (disposed || popups.size) throw Error("PC_LOGIN_POPUP_UNEXPECTED");
        // opener 조회를 기다리는 동안 두 번째 창이 같은 자리를 예약하지 못하게 한다.
        popups.add(popup);
        if ((await popup.opener()) !== root || disposed)
          throw Error("PC_LOGIN_POPUP_UNEXPECTED");
        popup.once("close", () => popups.delete(popup));
        await guard.ensureFrame(popup.mainFrame());
        await guard.waitForPage(popup);
        if (popup.url() === "about:blank") {
          await popup.waitForURL((value) => value.href !== "about:blank", {
            timeout: 10000,
          });
        }
        if (!navigationAllowed(popup.url()))
          throw Error("PC_LOGIN_POPUP_UNEXPECTED");
        await popup.bringToFront();
        return true;
      } catch {
        popups.delete(popup);
        await popup.close().catch(() => {});
        return false;
      }
    },
    /** 외부 인증 화면·콜백 처리 중에는 문항 관찰이나 로그인 성공 판정을 하지 않는다. */
    authenticationPage() {
      if (!root || root.isClosed()) throw Error("PC_LOGIN_WINDOW_CLOSED");
      for (const page of [root, ...popups]) {
        if (page.isClosed()) continue;
        if (page.url() === "about:blank" && page !== root) return null;
        if (!navigationAllowed(page.url()))
          throw Error("PC_INPUT_ORIGIN_CHANGED");
        const url = new URL(page.url());
        if (url.origin !== origin || callbackPaths.has(url.pathname))
          return null;
      }
      return [...popups].find((p) => !p.isClosed()) ?? root;
    },
    close() {
      disposed = true;
      flow = undefined;
      popups.clear();
    },
  };
}
