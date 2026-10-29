export const DESKTOP_ORIGIN = "https://k15b103.p.ssafy.io:28443";
export const DESKTOP_DOWNLOAD_URL = `${DESKTOP_ORIGIN}/downloads/Jobis-Web-Preview-x64.exe`;
export const DESKTOP_RELEASE_URL = `${DESKTOP_ORIGIN}/downloads/web-preview/latest.json`;

function parseVersion(value: string) {
  const match =
    value.length <= 128 &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(
      value,
    );
  if (!match) throw new Error("INVALID_VERSION");
  const pre = match[4]?.split(".") ?? [];
  if (pre.some((part) => /^0\d+$/.test(part))) throw new Error("INVALID_VERSION");
  return { core: match.slice(1, 4), pre };
}

// 정수의 자릿수와 문자열을 비교해 큰 버전 번호도 정밀도 손실 없이 처리한다.
function compareNumber(left: string, right: string) {
  return left.length !== right.length
    ? Math.sign(left.length - right.length)
    : left === right
      ? 0
      : left < right
        ? -1
        : 1;
}

export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left),
    b = parseVersion(right);
  for (let i = 0; i < 3; i++) {
    const result = compareNumber(a.core[i], b.core[i]);
    if (result) return result;
  }
  if (!a.pre.length || !b.pre.length)
    return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i],
      y = b.pre[i];
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    if (x === y) continue;
    const nx = /^\d+$/.test(x),
      ny = /^\d+$/.test(y);
    return nx && ny ? compareNumber(x, y) : nx !== ny ? (nx ? -1 : 1) : x < y ? -1 : 1;
  }
  return 0;
}

export type DesktopRelease = {
  schemaVersion: 1;
  channel: "preview";
  platform: "win32";
  arch: "x64";
  version: string;
  downloadUrl: string;
  bytes: number;
  sha256: string;
};

export function parseDesktopRelease(value: unknown): DesktopRelease {
  if (!value || typeof value !== "object") throw new Error("INVALID_RELEASE");
  const data = value as Record<string, unknown>;
  if (
    data.schemaVersion !== 1 ||
    data.channel !== "preview" ||
    data.platform !== "win32" ||
    data.arch !== "x64" ||
    typeof data.version !== "string" ||
    typeof data.downloadUrl !== "string" ||
    typeof data.bytes !== "number" ||
    !Number.isSafeInteger(data.bytes) ||
    data.bytes <= 0 ||
    typeof data.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(data.sha256)
  )
    throw new Error("INVALID_RELEASE");
  parseVersion(data.version);
  const url = new URL(data.downloadUrl);
  const prefix = `/downloads/web-preview/Jobis-Web-Preview-${data.version}-`;
  if (
    url.origin !== DESKTOP_ORIGIN ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.startsWith(prefix) ||
    !/^[0-9a-f]{8}-x64\.exe$/.test(url.pathname.slice(prefix.length))
  )
    throw new Error("INVALID_DOWNLOAD_URL");
  return data as DesktopRelease;
}
