/** 브라우저 안에서 실행한다. HTML의 name/form/tree 경계로만 그룹을 찾는다. */
export function describeNativeRadio(element) {
  const root = element.getRootNode();
  const members = [...root.querySelectorAll('input[type="radio"]')].filter(
    (node) => node.name === element.name && node.form === element.form,
  );
  const text = (node) => {
    if (!node) return "";
    const copy = node.cloneNode(true);
    copy
      .querySelectorAll?.(
        "input,textarea,select,script,style,[contenteditable]",
      )
      .forEach((e) => e.remove());
    return (copy.textContent || "").trim();
  };
  const named = (node) =>
    (node.getAttribute("aria-labelledby") || "")
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => text(root.getElementById?.(id)))
      .filter(Boolean)
      .join("\n") ||
    node.getAttribute("aria-label") ||
    [...(node.labels || [])].map(text).filter(Boolean).join("\n");
  const group = element.closest('[role="radiogroup"],fieldset');
  const label =
    group && (named(group) || text(group.querySelector(":scope > legend")));
  const options = members.slice(0, 101).map((node, index) => ({
    ref: `o${index}`,
    index,
    label: named(node),
    value: node.value,
    disabled:
      node.matches(":disabled") ||
      node.getAttribute("aria-disabled") === "true",
    visible:
      node.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
      node.getClientRects().length > 0,
  }));
  return {
    index: members.indexOf(element),
    name: element.name,
    label,
    valid:
      !!element.name &&
      !!label &&
      members.length >= 2 && members.length <= 100 &&
      members.every(
        (node) => node.closest('[role="radiogroup"],fieldset') === group,
      ),
    required: members.some(
      (node) => node.required || node.getAttribute("aria-required") === "true",
    ),
    options,
  };
}

export function nativeRadioMember(element, index) {
  return [
    ...element.getRootNode().querySelectorAll('input[type="radio"]'),
  ].filter((node) => node.name === element.name && node.form === element.form)[
    index
  ];
}

export function nativeRadioValue(element) {
  return [...element.getRootNode().querySelectorAll('input[type="radio"]')]
    .filter((node) => node.name === element.name && node.form === element.form)
    .map((node, index) => ({ index, value: node.value, checked: node.checked }))
    .filter((node) => node.checked);
}
