const queries = {
  college: "collegeName",
  "graduate-school": "collegeName",
  "high-school": "highschoolName",
  "college-major": "majorName",
  company: "companyName",
};

/** 공개 MRS 클라이언트에서 확인한 사전 검색만 허용한다. 저장/등록 요청은 포함하지 않는다. */
export function mrsReadRequest(request, origin) {
  try {
    if (origin !== "https://wins21.recruiter.co.kr" || request.method() !== "POST" ||
        request.isNavigationRequest() || request.redirectedFrom()) return false;
    const url = new URL(request.url()), frame = request.frame(), page = frame.page();
    if (url.origin !== "https://api-mrs-apl.recruiter.co.kr" || url.search || url.hash || url.username || url.password ||
        frame !== page.mainFrame() || !/^https:\/\/wins21\.recruiter\.co\.kr\/v1\/applicant\/resume-form\/[1-9][0-9]{0,9}\?step=2$/.test(frame.url())) return false;
    const match = /^\/applicant\/v1\/search-filter\/([a-z-]+)$/.exec(url.pathname);
    const key = match && queries[match[1]], raw = request.postData();
    if (!key || typeof raw !== "string" || raw.length > 500) return false;
    const value = JSON.parse(raw);
    return value && !Array.isArray(value) && Object.keys(value).join() === key &&
      typeof value[key] === "string" && value[key].trim().length > 0 && value[key].length <= 100 &&
      !/[\u0000-\u001f]/.test(value[key]);
  } catch { return false; }
}
