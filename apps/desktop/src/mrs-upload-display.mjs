/** 업로드 뒤 input이 사라지는 MRS2에서도 같은 제목 노드와 완료 파일명만 확인한다. */
export function mrsUploadDisplay(label, expected) {
  const visible = (e) =>
    e?.isConnected &&
    !e.closest('[hidden],[inert],[aria-hidden="true"]') &&
    e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  if (
    !visible(label) ||
    label.textContent.trim() !== expected.label ||
    label.ownerDocument.location.href !== expected.pageUrl
  )
    return false;
  const box = label.parentElement?.parentElement;
  const mirror = box?.querySelector(':scope > span[aria-hidden="true"]');
  if (
    !mirror ||
    mirror.textContent.trim() !== expected.label ||
    mirror.nextElementSibling !== label.parentElement ||
    box.querySelector("input,textarea,select,[contenteditable]")
  )
    return false;
  const names = [...box.querySelectorAll("p")].filter(
    (p) => p !== label && visible(p),
  );
  return names.length === 1 && names[0].textContent === expected.name;
}
