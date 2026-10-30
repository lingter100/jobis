export function buildIdentity(version, revision) {
  const match = /^0\.1\.0-preview\.(0|[1-9][0-9]*)$/.exec(version);
  if (!match || match[0] !== version || Number(match[1]) > 65535)
    throw new Error("INVALID_PREVIEW_VERSION");
  if (!/^[0-9a-f]{40}$/.test(revision) || revision.length !== 40)
    throw new Error("INVALID_SOURCE_REVISION");
  return { version, revision, windowsVersion: `0.1.0.${match[1]}` };
}
