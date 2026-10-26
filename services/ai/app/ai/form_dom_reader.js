/* runner가 로그인/분기 선택을 마친 뒤 page.evaluate에 전달할 순수 읽기 함수.
 * 브라우저 상태/답변/전체 HTML을 반환하지 않는다. 선택·입력·이동·제출도 하지 않는다.
 * 플랫폼별 form selector와 선택 완료 확인은 runner 소유 계약이다.
 */
(target) => {
  const forms = document.querySelectorAll(typeof target === "string" ? target : target.selector);
  const empty = reason => ({form_present: false, fields: [], unread_reasons: [reason]});
  const index = typeof target === "string" ? null : target.index;
  if (index === null && forms.length !== 1) return empty(forms.length ? "FORM_SELECTOR_AMBIGUOUS" : "FORM_NOT_PRESENT");
  if (index !== null && (!Number.isInteger(index) || index < 0 || index >= forms.length)) return empty("FORM_NOT_PRESENT");
  const form = forms[index ?? 0];
  const visible = node => {
    if (node.closest('[hidden],[aria-hidden="true"]')) return false;
    const s = getComputedStyle(node);
    return s.display !== "none" && s.visibility !== "hidden" && node.getClientRects().length > 0;
  };
  const reasons = new Set();
  const fields = [];
  const seen = new Set();
  // label内部の入力内容やスクリプトが textContent に混ざらないように除く。
  const text = node => {
    if (!node) return "";
    if (node.matches('input,textarea,select,script,style,[contenteditable]')) return "";
    const copy = node.cloneNode(true);
    copy.querySelectorAll('input,textarea,select,script,style,[contenteditable]').forEach(n => n.remove());
    return (copy.textContent || "").trim();
  };
  const controls = [...form.querySelectorAll('input,textarea,select')];
  if (controls.length > 512) return empty("FORM_TOO_LARGE");
  for (const control of controls) {
    const type = control.type;
    if (type === "password") { reasons.add("PASSWORD_CONTROL_PRESENT"); continue; }
    if (["hidden", "submit", "button", "reset", "image"].includes(type)) continue;
    if (!visible(control) || control.disabled) { reasons.add("HIDDEN_OR_DISABLED_CONTROL"); continue; }
    // id/nameがないものに順番ベースの恒久IDは付けない。
    const ref = control.id || control.name;
    if (!ref || ref.length > 200) { reasons.add("CONTROL_ID_MISSING"); continue; }
    if (seen.has(ref)) { reasons.add("DUPLICATE_CONTROL_REF"); continue; }
    seen.add(ref);
    const label = [...(control.labels || [])].map(text).filter(Boolean).join("\n")
      || control.getAttribute("aria-label") || "";
    if (!label || label.length > 8000) { reasons.add("CONTROL_LABEL_MISSING"); continue; }
    const described = (control.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    const description = described.map(id => {
      const node = document.getElementById(id);
      return node && form.contains(node) && visible(node) ? text(node) : "";
    }).filter(Boolean).join("\n");
    const kind = control.tagName === "TEXTAREA" ? "textarea" : control.tagName === "SELECT" ? "select"
      : ["radio", "checkbox", "file"].includes(type) ? type : "text";
    const limit = control.getAttribute("maxlength");
    const choices = control.tagName === "SELECT" ? [...control.options].map(o => o.label) : [];
    if (description.length > 8000 || choices.length > 512 || choices.some(c => c.length > 8000))
      return empty("FORM_TOO_LARGE");
    fields.push({control_ref: ref, label, description, control_type: kind,
      required: control.required || control.getAttribute("aria-required") === "true" ? true : null,
      html_maxlength: limit !== null && /^\d+$/.test(limit) && Number(limit) <= 1000000 ? Number(limit) : null,
      choices});
  }
  if (form.querySelector('iframe,[contenteditable],[role="combobox"],[role="textbox"]'))
    reasons.add("CUSTOM_OR_EMBEDDED_CONTROL");
  if (fields.length > 256) return empty("FORM_TOO_LARGE");
  reasons.add("UNOBSERVED_BRANCHES_AND_STEPS");
  return {form_present: true, fields, unread_reasons: [...reasons].sort()};
}
