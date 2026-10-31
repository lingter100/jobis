export function describeInputElement(element) {
  const root = element.getRootNode();
  const text = (node) => {
    if (!node) return "";
    const copy = node.cloneNode(true);
    copy
      .querySelectorAll?.(
        "input,textarea,select,script,style,[contenteditable]",
      )
      .forEach((child) => child.remove());
    return (copy.textContent || "").trim();
  };
  const refs = (attribute) =>
    (element.getAttribute(attribute) || "")
      .split(/\s+/)
      .filter(Boolean)
      .map((id) =>
        text(
          root.getElementById?.(id) || element.ownerDocument.getElementById(id),
        ),
      )
      .filter(Boolean)
      .join("\n");
  const label =
    refs("aria-labelledby") ||
    element.getAttribute("aria-label") ||
    [...(element.labels || [])].map(text).filter(Boolean).join("\n");
  const group = text(element.closest("fieldset")?.querySelector("legend"));
  return {
    tag: element.tagName.toLowerCase(),
    type: (element.type || "").toLowerCase(),
    role: (element.getAttribute("role") || "").trim().toLowerCase(),
    label,
    group,
    required:
      !!element.required || element.getAttribute("aria-required") === "true",
    maxLength: element.hasAttribute("maxlength")
      ? Number(element.getAttribute("maxlength"))
      : null,
    accept: (element.getAttribute("accept") || "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    disabled:
      element.matches(":disabled") || element.getAttribute("aria-disabled") === "true",
    readonly: !!element.readOnly,
    editable: element.isContentEditable,
    multiple: !!element.multiple,
    optionsCount: element.tagName === "SELECT" ? element.options.length : 0,
    options: element.tagName === "SELECT" ? [...element.options].slice(0, 101).map((option, index) => ({
      ref: `o${index}`, index, label: option.label.trim(), value: option.value,
      disabled: !!option.disabled || !!option.closest("optgroup")?.disabled || option.value === "",
    })) : [],
  };
}
