import { createHash } from "node:crypto";
import { AgentError } from "./agent-client.mjs";

// 저장 의미와 본문을 확인한 어댑터만 추가한다. 모델/웹/IPC에서 이 목록을 바꾸지 않는다.
const endpoints = Object.freeze({
  "lg-introduces.v1": Object.freeze({
    pageOrigin: "https://careers.lg.com",
    url: "https://api.careers.lg.com/rmk/aplc/saveApplicantFormIntroduces",
  }),
});

/** 중앙 저장 승인 소비·로컬 실행 의도 기록 뒤, 원문 본문 해시 하나에만 잠시 쓰기를 연다. */
export function createDraftWriteGate(plan, checkApproval, now = Date.now) {
  const endpoint = endpoints[plan?.adapterId];
  if (
    !endpoint ||
    plan.pageOrigin !== endpoint.pageOrigin ||
    !/^[a-f0-9]{64}$/.test(plan.bodySha256) ||
    !Number.isSafeInteger(plan.maxBytes) ||
    plan.maxBytes < 1 ||
    plan.maxBytes > 2_000_000 ||
    !Number.isFinite(plan.expiresAt) ||
    plan.expiresAt <= now() ||
    plan.expiresAt > now() + 30000 ||
    typeof checkApproval !== "function"
  )
    throw new AgentError("PC_DRAFT_WRITE_PLAN_INVALID");
  const expected = Object.freeze({ ...plan });
  let consumed = false,
    closed = false;
  return {
    url: endpoint.url,
    close() {
      closed = true;
    },
    blocksRedirect(request) {
      for (
        let previous = request.redirectedFrom(), depth = 0;
        previous && depth < 20;
        previous = previous.redirectedFrom(), depth++
      )
        if (previous.url() === endpoint.url && previous.method() === "POST")
          return true;
      return false;
    },
    async allows(request) {
      if (closed || consumed || now() >= expected.expiresAt) return false;
      try {
        if (
          request.url() !== endpoint.url ||
          request.method() !== "POST" ||
          request.isNavigationRequest() ||
          request.redirectedFrom() ||
          new URL(request.frame().url()).origin !== endpoint.pageOrigin ||
          !/^application\/json(?:\s*;|$)/i.test(
            request.headers()["content-type"] ?? "",
          )
        )
          return false;
        const body = request.postDataBuffer();
        if (
          !body ||
          body.length > expected.maxBytes ||
          createHash("sha256").update(body).digest("hex") !==
            expected.bodySha256
        )
          return false;
        // 승인 조회를 기다리는 동안 같은 요청이 와도 두 번 허용하지 않는다.
        consumed = true;
        await checkApproval();
        return !closed && now() < expected.expiresAt;
      } catch {
        return false;
      }
    },
  };
}

/** 저장 응답은 성공 증명이 아니다. 호출 뒤 별도의 서버 원문 재조회가 필요하다. */
export async function executeDraftWriteRequest(page, gate, body) {
  return page.evaluate(
    async ({ url, body }) => {
      const response = await fetch(url, {
        method: "POST",
        credentials: "include",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(15000),
      });
      return { httpStatus: response.status };
    },
    { url: gate.url, body },
  );
}
