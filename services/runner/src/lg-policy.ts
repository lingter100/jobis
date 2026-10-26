/** LG Careers 공개 클라이언트의 조회 호출을 확인해 고정한 목록(2026-10-26).
 * 이름 패턴으로 save/complete 요청까지 허용하지 않는다. 문항/현재 직무 읽기만 한다.
 */
export const LG_READ_POSTS = new Set([
  "/loginUserInfo", "/common/getSysCodeList", "/main/welcomeCheckInfo",
  "/job/retrieveJobNoticesDetail", "/job/retrieveJobNoticesDetailApply", "/job/retrieveApplicationStatus",
  "/job/retrieveJobNoticeRecentViewList", "/aplc/checkJobNoticeConsentStatus",
  "/aplc/retrieveApplicantFormBasicInfo", "/aplc/retrieveApplicantFormDetailInfo",
  "/aplc/retrieveApplicantFormCareers", "/aplc/retrieveApplicantFormIntroduces",
  "/aplc/retrieveJobNoticesItemsList", "/aplc/retrieveSettingDegreeList",
  "/aplc/retrieveIntroducesPreview", "/aplc/retrieveTabInfo", "/aplc/retrieveAgreementContents",
  "/aplc/retrievePolicyAgreeVersionCheck", "/aplc/retrievePolicyAgreeVersionInfo",
  "/aplc/code/sector", "/aplc/code/sectorSub", "/aplc/code/sectorDepartment",
  "/aplc/code/sectorJobCode", "/aplc/code/sectorWorkLocation",
].map(path => ["/loginUserInfo", "/common/getSysCodeList"].includes(path) ? path : "/rmk" + path));
export function lgReadRequest(site: string, url: URL, method: string) {
  return site === "careers.lg.com" && url.hostname === "api.careers.lg.com" && method === "POST"
    && !url.search && LG_READ_POSTS.has(decodeURIComponent(url.pathname).trim());
}
