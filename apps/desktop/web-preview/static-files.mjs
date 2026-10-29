import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/x-component; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

export function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export function isExternalWebUrl(value) {
  try {
    const url = new URL(value);
    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export async function staticFile(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // Windows 구분자·드라이브·NTFS 스트림과 점 경로를 모두 거부한다.
  if (
    !decoded.startsWith("/") ||
    /[\\\0:]/.test(decoded) ||
    decoded.split("/").some((part) => part === ".." || part === ".")
  )
    return null;
  const base = resolve(root);
  const file = resolve(base, "." + decoded);
  if (file !== base && !file.startsWith(base + sep)) return null;
  const candidates = extname(file)
    ? [file]
    : [resolve(file, "index.html"), file + ".html"];
  for (const candidate of candidates) {
    if (!candidate.startsWith(base + sep)) continue;
    try {
      if ((await stat(candidate)).isFile()) {
        return {
          path: candidate,
          contentType:
            mimeTypes[extname(candidate)] || "application/octet-stream",
        };
      }
    } catch (error) {
      if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error;
    }
  }
  return null;
}
