const queries = {
  college: "collegeName",
  "graduate-school": "collegeName",
  "high-school": "highschoolName",
  "college-major": "majorName",
  company: "companyName",
  license: "licenseName",
  "foreign-exam": "foreignExamName",
};

/** 공개 MRS 클라이언트에서 확인한 사전 검색만 허용한다. 저장/등록 요청은 포함하지 않는다. */
export function mrsReadRequest(request, origin) {
  try {
    if (origin !== "https://wins21.recruiter.co.kr" || request.method() !== "POST" ||
        request.isNavigationRequest() || request.redirectedFrom()) return false;
    const url = new URL(request.url()), frame = request.frame(), page = frame.page();
    if (url.origin !== "https://api-mrs-apl.recruiter.co.kr" || url.search || url.hash || url.username || url.password ||
        frame !== page.mainFrame()) return false;
    const stage=/^https:\/\/wins21\.recruiter\.co\.kr\/v1\/applicant\/resume-form\/[1-9][0-9]{0,9}\?step=([23])$/.exec(frame.url());
    const match = /^\/applicant\/v1\/search-filter\/([a-z-]+)$/.exec(url.pathname);
    const key = match && queries[match[1]], raw = request.postData();
    if (!key || !stage || stage[1]!==(['license','foreign-exam'].includes(match[1])?'3':'2') || typeof raw !== "string" || raw.length > 500) return false;
    const value = JSON.parse(raw);
    return value && !Array.isArray(value) && Object.keys(value).join() === key &&
      typeof value[key] === "string" && value[key].trim().length > 0 && value[key].length <= 100 &&
      !/[\u0000-\u001f]/.test(value[key]);
  } catch { return false; }
}

/** 현재 승인 원문을 검색하는 동안만 같은 페이지의 사전 조회를 연결한다. */
export function matchesMrsSearchLookup(request, source) {
  try {
    if (!source || !mrsReadRequest(request, source.origin) || request.frame().url() !== source.pageUrl) return false;
    const value = Object.values(JSON.parse(request.postData()));
    return value.length === 1 && value[0] === source.text;
  } catch { return false; }
}

/** 검색 인증 거절을 '검색 결과 없음'으로 해석하지 않는다. 로그인 값이나 응답 본문은 보관하지 않는다. */
export function watchMrsSearchAuthentication(page,source){
  let rejected=false;
  const response=r=>{
    if([401,403].includes(r.status())&&matchesMrsSearchLookup(r.request(),source))rejected=true;
  };
  page.on('response',response);
  return {check(){if(rejected)throw Error('PC_LOGIN_EXPIRED');},close(){page.off('response',response);}};
}
