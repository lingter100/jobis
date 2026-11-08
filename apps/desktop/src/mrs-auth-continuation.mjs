import { MRS_ORIGIN, MRS_API } from './mrs-transfer.mjs';

/** 관찰한 공고별 로그인 주소와 같은 기존 지원서만 GET으로 확인한다. 생성·로그인은 하지 않는다. */
export function mrsAuthenticationTarget(value, allowedOrigin) {
  const url = new URL(value);
  if (allowedOrigin !== MRS_ORIGIN || url.origin !== MRS_ORIGIN || url.username || url.password || url.hash ||
      !['/v1/applicant/write-resume/login','/v1/applicant/modify-resume/login'].includes(url.pathname) ||
      [...url.searchParams.keys()].sort().join() !== 'jobnoticeSn,systemKindCode' ||
      url.searchParams.get('systemKindCode') !== 'MRS2' ||
      !/^[1-9][0-9]{0,9}$/.test(url.searchParams.get('jobnoticeSn') ?? '')) return null;
  const notice = url.searchParams.get('jobnoticeSn');
  return {sourceUrl:url.href, pageUrl:`${MRS_ORIGIN}/v1/applicant/resume-form/${notice}?step=1`,
    readUrl:`${MRS_API}/applicant/v1/resume/step1?recruitNoticeSn=${notice}`};
}

/** 인증값·지원자 값은 페이지 밖으로 반환하지 않는다. 새 연결의 같은 지원자 여부만 비교한다. */
async function existingPrincipal(page, readUrl) {
  return page.evaluate(async url => {
    const token = localStorage.getItem('nmrs-access-token');
    if (!token) return null;
    try {
      const response = await fetch(url, {method:'GET', credentials:'include', redirect:'error',
        headers:{Authorization:'Bearer '+token}, signal:AbortSignal.timeout(10000)});
      if (!response.ok) return null;
      const text = await response.text(); if (text.length > 2_000_000) return null;
      const principal = JSON.parse(text).stepResumeItemAnswerDto?.basicInfoGroupAnswers;
      if (!principal || typeof principal !== 'object' || Array.isArray(principal) ||
          !['name','mobilePhone','email'].every(key => typeof principal[key] === 'string' && principal[key].trim())) return null;
      const bytes = new TextEncoder().encode(JSON.stringify(principal));
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), x=>x.toString(16).padStart(2,'0')).join('');
    } catch { return null; }
  }, readUrl);
}

export async function continueAuthenticatedMrsEntry(page, allowedOrigin, check, openReadOnly) {
  const target = mrsAuthenticationTarget(page.url(), allowedOrigin);
  if (!target || !openReadOnly) return null;
  await check();
  // 이전 행동 정책은 close 후에도 모든 요청을 차단한다. 그 경계를 풀지 않고 새 읽기 연결을 쓴다.
  const candidate = await openReadOnly(target.pageUrl);
  let accepted = false;
  try {
    await check();
    if (page.url() !== target.sourceUrl) throw Error('PC_MRS_AUTH_TARGET_CHANGED');
    if (candidate.page.url() !== target.pageUrl) return null;
    const principal = await existingPrincipal(candidate.page, target.readUrl);
    await check();
    if (!principal) return null;
    if (candidate.page.url() !== target.pageUrl || await existingPrincipal(candidate.page, target.readUrl) !== principal)
      throw Error('PC_MRS_AUTH_PRINCIPAL_CHANGED');
    await check();
    const audit = candidate.audit();
    if (audit.readOnly !== true || audit.allowedWriteRequests !== 0) throw Error('PC_MRS_AUTH_READ_ONLY_REQUIRED');
    accepted = true;
    return candidate;
  } finally { if (!accepted) await candidate.close(); }
}

/** 인증 완료 후 현재 공고의 작성본으로 복귀한다. 공개 공고를 다시 열어 완료된 인증을 잃지 않는다. */
export async function continueMrsLoginSuccess(page, sourceUrl, allowedOrigin, check, openReadOnly) {
  const target=mrsAuthenticationTarget(sourceUrl,allowedOrigin);
  if(!target||!openReadOnly||page.url()!==target.pageUrl)return null;
  await check();
  const expected=await existingPrincipal(page,target.readUrl);
  if(!expected)return null;
  const candidate=await openReadOnly(target.pageUrl);let accepted=false;
  try{
    await check();
    if(page.url()!==target.pageUrl||candidate.page.url()!==target.pageUrl)throw Error('PC_MRS_AUTH_TARGET_CHANGED');
    if(await existingPrincipal(candidate.page,target.readUrl)!==expected||
      await existingPrincipal(candidate.page,target.readUrl)!==expected)throw Error('PC_MRS_AUTH_PRINCIPAL_CHANGED');
    const audit=candidate.audit();
    if(audit.readOnly!==true||audit.allowedWriteRequests!==0)throw Error('PC_MRS_AUTH_READ_ONLY_REQUIRED');
    await check();accepted=true;return candidate;
  }finally{if(!accepted)await candidate.close();}
}
