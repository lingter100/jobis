// 공고 상세 페이지에서 본문 영역을 찾는다. 메뉴·머리글 등을 빼고, 자식 하나가 본문 무게의 85% 이상을 차지하면 그 안으로 내려간다.
// 무게 = 글자 수 + 큰 이미지·표·소제목 수. 글자만 세면 긴 소개글 한 칸이 이겨서 표·이미지 구획이 빠진다.
// window.__b103WholePage가 참이면(다른 사이트 공고를 iframe 주소로 직접 연 경우) 페이지 전체가 공고이므로 내려가지 않는다.
// 찾은 본문에는 data-b103-content, 본문 안의 메뉴·숨은 요소에는 data-b103-drop을 표시해 원문 캡처(capture_prep.js)에서 쓴다.
// 반환: "가중치@@SPLIT@@본문 HTML@@SPLIT@@본문 글"
() => {
  const DROP = "script,style,noscript,nav,header,footer,aside,form,button,iframe,svg,select,input,textarea,[role=navigation],[role=banner],[role=contentinfo],[aria-hidden=true]";
  const CHROME = /(^|[-_\s])(gnb|lnb|snb|header|footer|nav|navi|menu|breadcrumb|recent|related|share|banner|sitemap|quick|skip|top-?btn|popup|modal-bg|cookie|other-?(job|recruit)|list-?other)([-_\s]|$)/i;
  const isChrome = (el) => el.matches(DROP) || CHROME.test(el.id || "") || CHROME.test(typeof el.className === "string" ? el.className : "");
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  // 공고 이미지는 화면에 크게 보이는 이미지다 (추천 공고 썸네일처럼 작게 보이는 것은 세지 않는다)
  const imgs = (el) => [...el.querySelectorAll("img")].filter(i => { const r = i.getBoundingClientRect(); return r.width >= 400 && r.height >= 150; });
  const weight = (el) => {
    if (!el || isChrome(el) || !visible(el)) return 0;
    const text = (el.innerText || "").replace(/\s+/g, " ").trim().length;
    const links = [...el.querySelectorAll("a")].reduce((n, a) => n + (a.innerText || "").trim().length, 0);
    const blocks = el.querySelectorAll("table").length * 300 + el.querySelectorAll("h1,h2,h3,h4").length * 150;
    return Math.max(0, text - links * 1.5) + imgs(el).length * 800 + blocks;
  };
  document.querySelectorAll("[data-b103-content],[data-b103-drop]").forEach(e => {
    e.removeAttribute("data-b103-content");
    e.removeAttribute("data-b103-drop");
  });
  // 페이지가 본문 영역(main)을 밝혀 두었으면 그 안에서 찾는다
  const main = document.querySelector("main, [role=main]");
  // 페이지 전체가 공고일 때는 main 밖에도 공고 구획이 있다 (사람인: main에는 첫 구획만 있음)
  let node = !window.__b103WholePage && main && weight(main) >= 300 ? main : document.body;
  for (; !window.__b103WholePage;) {
    const total = weight(node);
    const kids = [...node.children].filter(c => !isChrome(c));
    const best = kids.map(c => [c, weight(c)]).sort((a, b) => b[1] - a[1])[0];
    if (!best || best[1] < total * 0.85) break;
    node = best[0];
  }
  node.setAttribute("data-b103-content", "1");
  // 본문 안에서는 확실한 것만 뺀다. 공고 페이지는 내용 블록 이름에도 banner·header 같은 말을 쓴다
  // (사람인 job-posting__banner = 회사가 올린 메인 공고 이미지). 이름만 보고 빼면 메인 이미지가 사라진다.
  const linkHeavy = (el) => {
    const text = (el.innerText || "").trim().length;
    const links = [...el.querySelectorAll("a")].reduce((n, a) => n + (a.innerText || "").trim().length, 0);
    return text === 0 || links >= text * 0.5;
  };
  // 크기가 0이어도 글이 넘쳐 보이는 요소가 있다 (사람인: 높이 0인 표 안의 지원분야 내용) → 정말 숨은 것만 뺀다
  const hidden = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return true;
    return !visible(el) && !(el.innerText || "").trim() && !el.querySelector("img");
  };
  const dropInside = (el) =>
    el.matches("script,style,noscript,button,select,input,textarea,form,iframe,[role=navigation]") ||
    hidden(el) ||
    (isChrome(el) && imgs(el).length === 0 && linkHeavy(el));
  for (const el of node.querySelectorAll("*")) {
    if (!el.parentElement.closest("[data-b103-drop]") && dropInside(el)) el.setAttribute("data-b103-drop", "1");
  }
  const clone = node.cloneNode(true);
  clone.querySelectorAll("[data-b103-drop]").forEach(e => e.remove());
  clone.querySelectorAll("img").forEach(i => { if (i.getAttribute("src")) i.setAttribute("src", new URL(i.getAttribute("src"), location.href).href); });
  clone.querySelectorAll("a").forEach(a => { if (a.getAttribute("href")) a.setAttribute("href", new URL(a.getAttribute("href"), location.href).href); });
  // 옛 JS 라이브러리가 객체 직렬화를 덮어쓰는 사이트(고용24)가 있어 문자열로 돌려준다
  return [String(weight(node)), clone.outerHTML, (clone.innerText || clone.textContent || "").trim()].join("@@SPLIT@@");
}
