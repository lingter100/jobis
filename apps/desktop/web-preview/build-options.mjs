// 포함된 계약 식별자다. 실제 사이트 전체 지원이나 최종 제출 완료를 의미하지 않는다.
export const AUTOMATION_CAPABILITIES = Object.freeze([
  "question_collection", "generic-question.v1", "local-work-preview.v1", "local-browser-control.v1", "generic-action.v1", "generic-protocol-recovery.v1",
]);

export function buildIdentity(version, revision) {
  const match = /^0\.1\.0-preview\.(0|[1-9][0-9]*)$/.exec(version);
  if (!match || match[0] !== version || Number(match[1]) > 65535)
    throw new Error("INVALID_PREVIEW_VERSION");
  if (!/^[0-9a-f]{40}$/.test(revision) || revision.length !== 40)
    throw new Error("INVALID_SOURCE_REVISION");
  return { version, revision, windowsVersion: `0.1.0.${match[1]}` };
}
