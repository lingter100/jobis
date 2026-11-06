/** 브라우저 안에서 실행한다. 그룹 후보는 실행 시 실제 파일 선택기까지 대조한다. */
export function describeHiddenFileSurface(element, expected) {
  if(element.tagName==='INPUT'&&element.type==='file'&&element.isConnected&&!element.matches(':disabled')&&
      element.ownerDocument.location.origin==='https://wins21.recruiter.co.kr'&&
      /^\/v1\/applicant\/resume-form\/[1-9][0-9]*$/.test(element.ownerDocument.location.pathname)){
    let box=element.parentElement;
    for(let depth=1;box&&depth<=6;depth++,box=box.parentElement){
      const controls=box.querySelectorAll('input:not([type="hidden"]),textarea,select,[contenteditable]');
      if(controls.length!==1||controls[0]!==element)break;
      const mirror=box.querySelector(':scope > span[aria-hidden="true"]');
      const labels=mirror?.nextElementSibling?.querySelectorAll(':scope > p')||[];
      if(!mirror||labels.length!==1)continue;
      const label=labels[0],text=label.textContent.trim();
      if(!text||text!==mirror.textContent.trim()||!label.checkVisibility({visibilityProperty:true,opacityProperty:true}))return null;
      const buttons=[...box.querySelectorAll('button')].filter(b=>b.innerText.trim()==='첨부파일 추가');
      const trigger=buttons.length===1?buttons[0]:null;
      const completed=!trigger&&[...box.querySelectorAll('button,p,a')].find(n=>n!==label&&n.textContent.trim()&&
        /\.(?:pdf|png|jpg|jpeg|zip|docx?|hwp)$/i.test(n.textContent.trim())&&n.checkVisibility({visibilityProperty:true,opacityProperty:true}));
      if((!trigger&&!completed)||buttons.length>1||box.closest('[hidden],[inert],[aria-hidden="true"]')||
        !box.checkVisibility({visibilityProperty:true,opacityProperty:true})||
        (trigger&&(trigger.type!=='button'||trigger.matches(':disabled')||!trigger.checkVisibility({visibilityProperty:true,opacityProperty:true}))))return null;
      if(expected&&(expected.label!==label||((expected.trigger||null)!==trigger&&!(expected.completed&&completed))))return null;
      return {controlId:element.id,label:text,mode:trigger?'mrs_chooser':'mrs_uploaded',labelId:label.id,labelFor:'',triggerId:trigger?.id||null,mrsDepth:depth};
    }
    return null;
  }
  if (
    element.tagName !== "INPUT" ||
    element.type !== "file" ||
    !element.isConnected ||
    element.matches(":disabled") ||
    !element.id
  )
    return null;
  const labels = [...(element.labels || [])];
  const root = element.getRootNode();
  let label = labels.length === 1 ? labels[0] : null;
  let trigger = null;
  let completed = null;
  if (!labels.length) {
    const group = element.closest(
      '[role="group"][data-scope="field"][data-part="root"]',
    );
    const candidates = group?.querySelectorAll("label");
    const controls = group?.querySelectorAll(
      'input:not([type="hidden"]),textarea,select,[contenteditable]',
    );
    const upload = element.closest(
      '[data-scope="file-upload"][data-part="root"]',
    );
    const buttons = upload ? [...upload.querySelectorAll(
      '[data-part="dropzone"][role="button"],[data-part="trigger"]',
    )].filter(button => !(button.dataset.scope === "tooltip" &&
      button.closest('[data-part="item"][data-type="accepted"]'))) : null;
    label = candidates?.length === 1 ? candidates[0] : null;
    const linked = label?.htmlFor ? root.getElementById?.(label.htmlFor) : null;
    if (
      !group ||
      !label ||
      controls?.length !== 1 ||
      controls[0] !== element ||
      label.closest('[role="group"]') !== group ||
      !upload ||
      !group.contains(upload) ||
      !buttons || buttons.length > 1 ||
      (linked && linked !== element)
    )
      return null;
    trigger = buttons[0] || null;
    if (!trigger) {
      const items = upload.querySelectorAll('[data-part="item"][data-type="accepted"]');
      const names = upload.querySelectorAll('[data-part="item-name"][data-type="accepted"]');
      if (items.length !== 1 || names.length !== 1 || !items[0].contains(names[0]) ||
        !names[0].textContent || element.files.length > 1 ||
        (element.files.length === 1 && names[0].textContent !== element.files[0].name)) return null;
      completed = names[0];
    }
  } else if (
    !label ||
    label.control !== element ||
    label.htmlFor !== element.id
  )
    return null;
  if (
    expected &&
    (expected.label !== label || ((expected.trigger || null) !== trigger &&
      !(expected.completed && completed && element.files.length === 1)))
  )
    return null;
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
    (completed && (blocked(completed) || !completed.checkVisibility({visibilityProperty:true,opacityProperty:true}))) ||
    (trigger &&
      (blocked(trigger) ||
        !trigger.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
          contentVisibilityAuto: true,
        }) ||
        ![...trigger.getClientRects()].some(
          (r) => r.width > 0 && r.height > 0,
        ))) ||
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
  return {
    controlId: element.id,
    label: text,
    mode: trigger ? "group_chooser" : completed ? "group_uploaded" : "explicit_label",
    labelId: label.id,
    labelFor: label.htmlFor,
    triggerId: trigger?.id || null,
  };
}
