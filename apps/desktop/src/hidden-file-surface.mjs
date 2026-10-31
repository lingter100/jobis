/** 브라우저 안에서 실행한다. 화면의 명시적 라벨이 가리키는 숨김 파일 칸만 인정한다. */
export function describeHiddenFileSurface(element, expectedLabel) {
  if (
    element.tagName !== "INPUT" ||
    element.type !== "file" ||
    !element.isConnected ||
    element.matches(":disabled") ||
    !element.id
  )
    return null;
  const labels = [...(element.labels || [])];
  if (labels.length !== 1) return null;
  const label = labels[0];
  if (
    (expectedLabel && expectedLabel !== label) ||
    label.control !== element ||
    label.htmlFor !== element.id
  )
    return null;
  const root = element.getRootNode();
  if (
    [...root.querySelectorAll("[id]")].filter((e) => e.id === element.id)
      .length !== 1
  )
    return null;
  const blocked = (node) => {
    while (node) {
      if (node.nodeType === 1) {
        const style = getComputedStyle(node);
        if (
          node.hidden ||
          node.inert ||
          node.getAttribute("aria-hidden") === "true" ||
          node.getAttribute("aria-disabled") === "true" ||
          node.matches(":disabled") ||
          style.display === "none" ||
          style.visibility !== "visible" ||
          Number(style.opacity) === 0 ||
          style.contentVisibility === "hidden"
        )
          return true;
      }
      node = node.parentElement || node.getRootNode()?.host;
    }
    return false;
  };
  // input 자체의 hidden/aria-hidden은 커스텀 업로드 UI의 정상 구현일 수 있다.
  if (
    blocked(element.parentElement || root.host) ||
    blocked(label) ||
    !label.checkVisibility({
      visibilityProperty: true,
      opacityProperty: true,
      contentVisibilityAuto: true,
    }) ||
    ![...label.getClientRects()].some((r) => r.width > 0 && r.height > 0)
  )
    return null;
  const copy = label.cloneNode(true);
  copy
    .querySelectorAll("input,textarea,select,script,style,[contenteditable]")
    .forEach((e) => e.remove());
  const text = (copy.textContent || "").trim();
  if (!text || text.length > 9000) return null;
  return { controlId: element.id, label: text };
}
