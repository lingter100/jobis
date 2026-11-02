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
  let label =
    refs("aria-labelledby") ||
    element.getAttribute("aria-label") ||
    [...(element.labels || [])].map(text).filter(Boolean).join("\n");
  let groupBinding = null;
  let inputBinding = null;
  // 일부 양식은 label과 input을 같은 작은 영역에 놓고 for/ARIA만 빠뜨린다.
  // 여러 칸의 공통 제목이나 placeholder는 어느 칸의 답인지 보장하지 못한다.
  if (!label && element.tagName === "INPUT" &&
      ["text", "search", "email", "tel", "url"].includes(element.type) &&
      ["", "textbox"].includes((element.getAttribute("role") || "").trim().toLowerCase())) {
    let container = element.parentElement;
    for (let depth = 1; container && depth <= 4; depth++, container = container.parentElement) {
      if (["BODY", "HTML", "FORM"].includes(container.tagName)) break;
      const controls = container.querySelectorAll('input:not([type="hidden"]),textarea,select,[contenteditable]');
      const labels = container.querySelectorAll("label");
      if (controls.length !== 1 || controls[0] !== element || labels.length > 1) break;
      if (!labels.length) continue;
      const candidate = labels[0];
      // 잘못 연결된 for를 가까운 거리만으로 무시하지 않는다.
      if ((candidate.htmlFor && candidate.control !== element) ||
          candidate.closest('[hidden],[inert],[aria-hidden="true"]') ||
          !candidate.checkVisibility({visibilityProperty:true,opacityProperty:true,contentVisibilityAuto:true})) break;
      label = text(candidate);
      if (label) inputBinding = {depth,containerId:container.id,labelId:candidate.id,labelFor:candidate.htmlFor};
      break;
    }
  }
  if (!label && (element.tagName === "TEXTAREA" || element.type === "file")) {
    const region = element.closest('[role="group"]');
    const controls = region?.querySelectorAll(
      'input:not([type="hidden"]),textarea,select,[contenteditable]',
    );
    const labels = region?.querySelectorAll("label");
    const candidate = labels?.length === 1 ? labels[0] : null;
    const linked = candidate?.htmlFor
      ? root.getElementById?.(candidate.htmlFor)
      : null;
    if (
      region &&
      controls?.length === 1 &&
      controls[0] === element &&
      candidate &&
      candidate.closest('[role="group"]') === region &&
      (!linked || linked === element || linked.contains(element)) &&
      !candidate.closest('[hidden],[inert],[aria-hidden="true"]') &&
      candidate.checkVisibility({
        visibilityProperty: true,
        opacityProperty: true,
        contentVisibilityAuto: true,
      })
    ) {
      label = text(candidate);
      groupBinding = {
        id: region.id,
        labelId: candidate.id,
        labelFor: candidate.htmlFor,
      };
    }
  }
  let maxLength = element.hasAttribute("maxlength")
    ? Number(element.getAttribute("maxlength"))
    : null;
  let limitRequiresReview = false,
    limitBasis = maxLength === null ? null : "native_utf16";
  if ((groupBinding || inputBinding) && element.type !== "file") {
    const matches = [
      ...label.matchAll(/최대\s*([1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)\s*자/g),
    ];
    const remainder = label.replace(
      /최대\s*([1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)\s*자/g,
      "",
    );
    const otherLimit =
      /최대|최소|이내|이상|이하|바이트|bytes?|단어|words?|maximum|minimum|max\s*length/i.test(
        remainder,
      );
    if (matches.length === 1 && !otherLimit) {
      const displayedLimit = Number(matches[0][1].replaceAll(",", ""));
      if (
        !Number.isSafeInteger(displayedLimit) ||
        displayedLimit > 1000000 ||
        (maxLength !== null && maxLength !== displayedLimit)
      )
        limitRequiresReview = true;
      else {
        maxLength = displayedLimit;
        // 사이트 카운터의 구현을 추측하지 않는다. 공백 포함 UTF16으로 더 엄격하게 제한한다.
        limitBasis = "displayed_characters_conservative_utf16";
      }
    } else if (matches.length || otherLimit) limitRequiresReview = true;
  }
  const group = text(element.closest("fieldset")?.querySelector("legend"));
  return {
    tag: element.tagName.toLowerCase(),
    type: (element.type || "").toLowerCase(),
    role: (element.getAttribute("role") || "").trim().toLowerCase(),
    label,
    group,
    groupBinding,
    inputBinding,
    limitBasis,
    limitRequiresReview,
    required:
      !!element.required ||
      element.getAttribute("aria-required") === "true" ||
      !!(
        groupBinding &&
        element.closest('[role="group"]')?.querySelector("label[data-required]")
      ),
    maxLength,
    accept: (element.getAttribute("accept") || "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    disabled:
      element.matches(":disabled") ||
      element.getAttribute("aria-disabled") === "true",
    readonly: !!element.readOnly,
    editable: element.isContentEditable,
    multiple: !!element.multiple,
    optionsCount: element.tagName === "SELECT" ? element.options.length : 0,
    options:
      element.tagName === "SELECT"
        ? [...element.options].slice(0, 101).map((option, index) => ({
            ref: `o${index}`,
            index,
            label: option.label.trim(),
            value: option.value,
            disabled:
              !!option.disabled ||
              !!option.closest("optgroup")?.disabled ||
              option.value === "",
          }))
        : [],
  };
}
