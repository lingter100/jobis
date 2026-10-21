// 원문 캡처 준비. extract_content.js가 표시한 본문(data-b103-content)이 한 장에 온전히 찍히도록 페이지를 정리한다.
// 페이지 내용은 바꾸지 않고 보이는 방식만 바꾼다: 애니메이션 끄기, 메뉴 숨기기, 스크롤 상자·팝업 펼치기.
() => {
  const node = document.querySelector("[data-b103-content]");
  if (!node) return "no-content";
  const style = document.createElement("style");
  style.textContent = `
    *, *::before, *::after { animation: none !important; transition: none !important; }
    [data-b103-drop] { display: none !important; }
    [data-b103-content], [data-b103-content] * { opacity: 1 !important; transform: none !important; }
  `;
  document.head.appendChild(style);
  for (let el = node; el && el !== document.documentElement; el = el.parentElement) {
    const s = el.style;
    s.setProperty("overflow", "visible", "important");
    s.setProperty("max-height", "none", "important");
    if (el !== node) s.setProperty("height", "auto", "important");
    // 가운데 정렬된 팝업은 펼치면 위쪽이 페이지 밖으로 나가 찍히지 않는다 → 위쪽에 붙인다
    s.setProperty("transform", "none", "important");
    s.setProperty("translate", "none", "important");
    const cs = getComputedStyle(el);
    if (cs.display.includes("flex") || cs.display.includes("grid")) {
      s.setProperty("align-items", "flex-start", "important");
      s.setProperty("justify-content", "flex-start", "important");
    }
    if (cs.position === "fixed" || cs.position === "sticky" || cs.position === "absolute") {
      s.setProperty("position", "absolute", "important");
      s.setProperty("top", "0", "important");
      s.setProperty("bottom", "auto", "important");
    } else if (cs.position === "relative") {
      s.setProperty("top", "0", "important");
    }
    s.setProperty("margin-top", "0", "important");
  }
  // 본문 안의 스크롤 상자도 펼친다 (페이지 전체를 공고로 찍을 때 body 아래 상자가 창 높이로 잘리던 문제)
  for (const el of [document.documentElement, document.body, ...node.querySelectorAll("*")]) {
    const cs = getComputedStyle(el);
    const scrolls = /(auto|scroll|hidden)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 5;
    if (scrolls || el === document.documentElement || el === document.body) {
      el.style.setProperty("overflow", "visible", "important");
      el.style.setProperty("height", "auto", "important");
      el.style.setProperty("max-height", "none", "important");
    }
  }
  // 본문을 가리는 고정 머리글·메뉴는 숨긴다 (본문을 담은 요소는 제외)
  for (const el of document.querySelectorAll("body *")) {
    if (el.contains(node) || node.contains(el)) continue;
    const pos = getComputedStyle(el).position;
    if (pos === "fixed" || pos === "sticky" || el.matches("header, nav, [role=banner], [role=navigation]")) {
      el.style.setProperty("visibility", "hidden", "important");
    }
  }
  const top = node.getBoundingClientRect().top + window.scrollY;
  return top >= 0 ? "ok" : "above-page";
}
