export type PcDevice = {
  deviceId: string;
  label: string;
  online: boolean;
  expiresAt: string;
  lastSeenAt?: string | null;
};

/** 지금 이 앱의 기기 번호. 브라우저나 예전 앱에서는 빈 값이다. */
export async function thisPcDeviceId() {
  const state = await window.jobisAutomation?.status().catch(() => null);
  return state?.deviceId ?? "";
}

/**
 * 작업을 보낼 PC의 기본값. 지금 이 앱의 PC가 목록에 있으면 그것을 고른다.
 * 온라인인 첫 PC를 고르면 PC가 여러 대일 때 작업이 다른 PC로 갔다(2026-11-17).
 */
export function preferredPc<T extends { deviceId: string; online: boolean }>(
  devices: T[],
  thisId: string,
): T | undefined {
  return (
    devices.find((device) => device.deviceId === thisId) ?? devices.find((device) => device.online)
  );
}

/** 목록에 보일 PC 이름. 이 PC는 표시하고, 이름이 같은 PC가 있으면 번호 앞자리로 가린다. */
export function pcDeviceName(
  device: { deviceId: string; label: string },
  thisId: string,
  all: { deviceId: string; label: string }[] = [],
) {
  const same = all.filter((other) => other.label === device.label).length > 1;
  return [
    device.label,
    same ? device.deviceId.slice(0, 8) : "",
    device.deviceId === thisId ? "이 PC" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 꺼진 PC가 마지막으로 접속한 때. 안 쓰는 PC를 가려 연결을 끊기 쉽게 한다. */
export function pcLastSeen(
  device: { online: boolean; lastSeenAt?: string | null },
  now = Date.now(),
) {
  if (device.online) return "온라인";
  const seen = device.lastSeenAt ? Date.parse(device.lastSeenAt) : NaN;
  if (!Number.isFinite(seen)) return "오프라인";
  const minutes = Math.max(1, Math.round((now - seen) / 60000));
  if (minutes < 60) return `${minutes}분 전 접속`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}시간 전 접속`;
  return `${Math.round(minutes / (60 * 24))}일 전 접속`;
}
export type PcJob = {
  jobId: string;
  deviceId: string;
  state: string;
  generation: number;
  expiresAt: string;
  errorCode?: string;
};
const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");

/** 한 계정에 연결할 수 있는 PC 수. 서버의 PC_DEVICE_LIMIT 기준과 같다. */
export const PC_DEVICE_MAX = 5;

/** 화면이 원인별로 안내할 수 있게 서버 오류 코드와 상태를 함께 싣는다. 응답을 받지 못했으면 status가 0이다. */
export class PcApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "PcApiError";
  }
}

const SERVER_MESSAGE = "Jobis 서버가 응답하지 않아요. 잠시 후 다시 시도해 주세요.";

/** 응답을 받지 못했을 때의 안내. 기기가 오프라인이라고 알려 줄 때만 인터넷 문제로 본다. */
export function pcUnreachableMessage() {
  return typeof navigator !== "undefined" && navigator.onLine === false
    ? "인터넷에 연결되지 않았어요. 연결을 확인한 뒤 다시 시도해 주세요."
    : SERVER_MESSAGE;
}

async function send(url: string, init: RequestInit) {
  try {
    return await fetch(url, init);
  } catch {
    throw new PcApiError(pcUnreachableMessage(), "NETWORK_ERROR", 0);
  }
}

export async function pcCall<T>(path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    const response = await send(base + "/api/v1/auth/csrf", {
      credentials: "include",
      cache: "no-store",
    });
    const csrf = await response.json().catch(() => null);
    if (!response.ok || typeof csrf?.headerName !== "string")
      throw new PcApiError(SERVER_MESSAGE, "SERVER_ERROR", response.status);
    headers[csrf.headerName] = csrf.token;
    headers["Content-Type"] = "application/json";
  }
  const r = await send(base + "/api/v1/" + path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    cache: "no-store",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await r.json().catch(() => ({}));
  if (!r.ok) {
    const errors: Record<string, string> = {
      PC_CONNECTION_CODE_INVALID:
        "연결 코드가 없거나 만료됐습니다. PC 앱의 코드를 다시 확인해 주세요.",
      PC_DEVICE_LIMIT: `연결된 PC가 ${PC_DEVICE_MAX}대입니다. 사용하지 않는 연결을 먼저 해제해 주세요.`,
      PC_DEVICE_LABEL_INVALID: "PC 이름은 1~64자로 적어 주세요.",
      PC_DEVICE_NOT_FOUND: "이 PC 연결이 해제되거나 만료됐습니다. 다시 연결해 주세요.",
      PC_DEVICE_REQUIRED:
        "새 문항을 확인하려면 PC 앱을 연결해 주세요. 저장된 문항은 계속 볼 수 있습니다.",
      PC_QUESTION_ALREADY_RUNNING:
        "다른 조회가 진행 중입니다. 완료를 기다리거나 기존 요청을 취소한 뒤 다시 확인해 주세요.",
      GENERIC_QUESTION_NOT_ENABLED:
        "범용 문항 확인 연결을 준비 중입니다. 저장된 문항은 계속 볼 수 있어요.",
      GENERIC_QUESTION_RESULT_INVALID:
        "문항 결과를 저장하기 전 검증을 통과하지 못했습니다. 앱의 진행 상태를 확인해 주세요.",
      AUTHENTICATION_REQUIRED: "Jobis에 로그인한 뒤 이용해 주세요.",
      SOURCE_POSITION_CHANGED:
        "공고의 직무나 지원 주소가 바뀌었습니다. 공고에서 다시 시작해 주세요.",
      FORM_WORKSPACE_RATE_LIMITED: "요청이 많습니다. 잠시 후 다시 시도해 주세요.",
    };
    const code = typeof value.code === "string" ? value.code : "";
    // 서버가 답하지 못한 것(점검·장애)과 요청이 거절된 것을 나눠 안내한다.
    const fallback =
      r.status >= 500
        ? SERVER_MESSAGE
        : "PC 연결 요청을 처리하지 못했습니다. 잠시 후 다시 확인해 주세요.";
    throw new PcApiError(
      errors[code] || fallback,
      code || (r.status >= 500 ? "SERVER_ERROR" : "REQUEST_FAILED"),
      r.status,
    );
  }
  return value as T;
}
export const pcDevices = () => pcCall<PcDevice[]>("pc-question-devices");
export const activePcJob = (job: PcJob | null) =>
  !!job && ["queued", "running", "waiting_auth"].includes(job.state);
export const pcJobMessage = (job: PcJob) =>
  ({
    queued: "PC에서 작업을 받기를 기다리고 있어요. PC 앱이 켜져 있는지 확인해 주세요.",
    running: "PC에서 문항을 자동으로 확인하고 있어요.",
    waiting_auth: "PC에 열린 채용 사이트에서 로그인해 주세요. 완료되면 자동으로 이어갑니다.",
    succeeded: "문항을 중앙에 저장했어요. 저장된 결과를 다시 불러왔습니다.",
    cached: "저장된 문항을 불러왔어요. 새 수집이나 로그인은 실행하지 않았습니다.",
    cancelled: "문항 확인 요청이 취소됐어요.",
    expired: "PC 요청 시간이 지났습니다. 앱을 켜고 다시 요청해 주세요.",
    failed:
      "PC에서 문항을 확인하지 못했습니다. 앱과 채용 사이트 상태를 확인하고 다시 요청해 주세요.",
  })[job.state] || "PC 작업 상태를 확인하고 있어요.";
