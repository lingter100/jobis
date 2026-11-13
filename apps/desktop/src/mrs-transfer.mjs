import {mrsPortfolioBinding} from './mrs-portfolio-field.mjs';
import { createHash } from "node:crypto";
import {mrsPhotoBinding,mrsPhotoDimensions,mrsPhotoRatioOk} from './mrs-photo.mjs';
import {verifyMrsPhotoReference} from './mrs-upload-recovery.mjs';

export const MRS_ORIGIN = "https://wins21.recruiter.co.kr";
export const MRS_API = "https://api-mrs-apl.recruiter.co.kr";
const require = (value, code = "PC_MRS_REQUEST_UNCONFIRMED") => {
  if (!value) throw Error(code);
};
export const mrsHash = (value) =>
  createHash("sha256").update(value).digest("hex");

/** 확인한 회사·지원서·단계만 허용한다. 최종 점검/제출과 임의 API는 받지 않는다. */
export function mrsTarget(value) {
  const url = new URL(value),
    match = /^\/v1\/applicant\/resume-form\/([1-9][0-9]{0,9})$/.exec(
      url.pathname,
    );
  require(url.origin === MRS_ORIGIN &&
    !url.username &&
    !url.password &&
    !url.hash &&
    match &&
    [...url.searchParams.keys()].join() === "step" &&
    /^[1-4]$/.test(url.searchParams.get("step")), "PC_MRS_TARGET_INVALID");
  const notice = match[1],
    step = url.searchParams.get("step");
  return {
    pageUrl: url.href,
    notice,
    step,
    saveUrl: `${MRS_API}/applicant/v1/resume/step${step}`,
    readUrl: `${MRS_API}/applicant/v1/resume/step${step}?recruitNoticeSn=${notice}`,
    configUrl: `${MRS_API}/applicant/v1/recruit-notice/resume/item?recruitNoticeSn=${notice}&stepItemSn=${step}`,
  };
}

/** 인증값은 페이지 메모리 안에서만 사용한다. 호출자는 확인한 읽기 주소만 선택한다. */
export async function readMrsStep(page, target, kind = "answer") {
  require(page.url() === target.pageUrl, "PC_MRS_TARGET_CHANGED");
  require(JSON.stringify(mrsTarget(target.pageUrl)) ===
    JSON.stringify(target), "PC_MRS_TARGET_INVALID");
  const url =
    kind === "config"
      ? target.configUrl
      : kind === "sectors"
        ? `${MRS_API}/applicant/v1/recruit-notice/recruit-sectors?recruitNoticeSn=${target.notice}`
      : kind === "principal"
        ? `${MRS_API}/applicant/v1/resume/step1?recruitNoticeSn=${target.notice}`
        : target.readUrl;
  require(["answer", "config", "principal", "sectors"].includes(kind));
  return page.evaluate(async (url) => {
    const token = localStorage.getItem("nmrs-access-token");
    if (!token) throw Error("PC_LOGIN_REQUIRED");
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      credentials: "include",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error("PC_MRS_READ_FAILED");
    const text = await response.text();
    if (text.length > 2000000) throw Error("PC_MRS_RESPONSE_LIMIT");
    return JSON.parse(text);
  }, url);
}

/** 공개 양식 설정과 DOM 제목이 유일하게 일치해야 첨부 슬롯을 선택한다. */
export function mrsFileBinding(config, field) {
  if(field.filePurpose==='PORTFOLIO')return mrsPortfolioBinding(config,field);
  if(field.filePurpose==='PHOTO'&&field.label==='증명사진')return mrsPhotoBinding(config);
  const candidates = [];
  const walk = (item) => {
    if (
      item.activeStatus === "ACTIVE" &&
      item.questionType === "ATTACH_FILE" &&
      item.title === field.label
    )
      candidates.push(item);
    for (const child of item.childrenItemList || []) walk(child);
  };
  walk(config.item);
  require(candidates.length === 1, "PC_MRS_FILE_FIELD_UNCONFIRMED");
  const item = candidates[0];
  if (field.filePurpose === "TRANSCRIPT" && item.itemSn === 143)
    return {
      systemItem: 143,
      path: ["additionalAttachFileGroupAnswer", "resumeTranscriptFile"],
    };
  require(field.filePurpose === "GRADUATION" &&
    item.itemSn === 9001 &&
    Number.isSafeInteger(item.attachFileQuestion?.sn) &&
    item.attachFileQuestion.sn > 0, "PC_MRS_FILE_FIELD_UNCONFIRMED");
  return {
    systemItem: 9001,
    path: [
      "additionalAttachFileGroupAnswer",
      "additionalQuestionAnswers",
      "questionAttachFileAnswerList",
      "questionSn-" + item.attachFileQuestion.sn,
    ],
  };
}

/**
 * 승인 원본이 4:5면 사이트의 강제 크롭 결과를 보내지 않고 승인 원본 한 개로 고정한다.
 * 4:5가 아니면 사이트 자르기 창이 4:5로 자른 결과를 그대로 보낸다(2026-11-13 사용자 결정: 자동 자르기).
 * 이때도 같은 파일 이름의 JPEG 한 개이고 4:5 비율(반올림 오차 허용)인지 확인한다.
 */
export async function mrsOriginalPhotoMultipart(body,contentType,file,bytes){
  const dimensions=mrsPhotoDimensions(bytes,file.mimeType,{ratio:false});
  require(mrsHash(bytes)===file.sha256&&body?.length>0&&body.length<52*1024*1024);
  const original=await new Response(body,{headers:{'Content-Type':contentType}}).formData();
  require([...original.keys()].join()==='file');
  const candidate=original.get('file');
  require(candidate&&candidate.name===file.name&&candidate.type==='image/jpeg'&&candidate.size>0);
  if(!mrsPhotoRatioOk(dimensions)){
    const cropped=Buffer.from(await candidate.arrayBuffer());
    require(mrsPhotoRatioOk(mrsPhotoDimensions(cropped,'image/jpeg',{ratio:false}),2),'PC_MRS_PHOTO_RATIO_REQUIRES_REVIEW');
    return {body,contentType,cropped:true};
  }
  const data=new FormData();data.append('file',new Blob([bytes],{type:file.mimeType}),file.name);
  const response=new Response(data),encoded=Buffer.from(await response.arrayBuffer()),type=response.headers.get('content-type');
  await verifyMrsMultipart(encoded,type,file,bytes);
  return {body:encoded,contentType:type};
}

/** 빈 교육 이력은 추가 버튼만 보여 준다. 저장 없이 첫 이력 편집 구역을 펼친다. */
export async function prepareMrsSurface(page) {
  const target = mrsTarget(page.url());
  await page
    .getByRole("button", { name: "임시저장", exact: true })
    .waitFor({ timeout: 15000 });
  // 첫 빈 학력 편집 구역만 연다. 선택 기본값도 중앙 자료로 승인하기 전에는 저장하지 않는다.
  if(target.step==='2') {
    const button=page.getByRole('button',{name:'대학교',exact:true});
    if(await button.count()===1 && await button.isVisible() && await button.getAttribute('type')==='button')
      await button.click({timeout:5000});
  }
  if (
    target.step === "3" &&
    (await page
      .locator('input[name="educationAnswers.0.educationName"]')
      .count()) === 0
  ) {
    const button = page.getByRole("button", {
      name: "교육이수사항",
      exact: true,
    });
    if ((await button.count()) === 1 && (await button.isVisible())) {
      require((await button.getAttribute("type")) === "button");
      await button.click({ timeout: 5000 });
    }
  }
}

/** multipart 안에 승인한 파일 하나만 있고 이름·형식·바이트가 모두 같은지 확인한다. */
export async function verifyMrsMultipart(body, contentType, file, bytes) {
  require(
    Buffer.isBuffer(body) &&
      body.length <= bytes.length + 2048 &&
      /^multipart\/form-data;\s*boundary=[A-Za-z0-9-]{1,100}$/.test(
        contentType,
      ),
  );
  const data = await new Response(body, {
    headers: { "Content-Type": contentType },
  }).formData();
  require([...data.keys()].join() === "file");
  const value = data.get("file");
  require(
    value &&
      typeof value.arrayBuffer === "function" &&
      value.name === file.name &&
      value.type === file.mimeType &&
      value.size === bytes.length,
  );
  const actual = Buffer.from(await value.arrayBuffer());
  try {
    require(actual.equals(bytes) && mrsHash(actual) === file.sha256);
  } finally {
    actual.fill(0);
  }
}

/** 승인 파일의 해당 첨부 영역에만 전송 1회를 허용한다. 저장과 제출은 계속 차단된다. */
export async function attachMrsTransfer(
  page,
  { file, bytes, check, systemItem, record, recoveredProof, allowRecoveryFile = undefined },
) {
  const target = mrsTarget(page.url());
  require(typeof check === "function" &&
    Buffer.isBuffer(bytes) &&
    bytes.length > 0 &&
    bytes.length <= 10485760 &&
    mrsHash(bytes) === file.sha256 &&
    [117,143,9001].includes(systemItem), "PC_MRS_FILE_INVALID");
  require(systemItem===117?target.step==='1':target.step==='2','PC_MRS_FILE_INVALID');
  if(recoveredProof){
    require(systemItem===117&&recoveredProof.systemItem===117&&recoveredProof.name===file.name&&recoveredProof.sha256===file.sha256&&recoveredProof.size===bytes.length,'PC_UPLOAD_RECOVERY_REQUIRES_REVIEW');
    await check();await verifyMrsPhotoReference(page,recoveredProof,{allowFile:allowRecoveryFile});
  }
  const url = `${MRS_API}/applicant/v1/attach-file/upload/resume?systemResumeItemSn=${systemItem}`;
  let consumed = false,
    closed = false,
    proof,
    error, delivered=false;
  const handler = async (route) => {
    const request = route.request();
    if (request.url() !== url) return route.fallback();
    try {
      require(
        !closed &&
          !consumed &&
          request.method() === "POST" &&
          !request.redirectedFrom() &&
          !request.isNavigationRequest() &&
          page.url() === target.pageUrl &&
          request.frame() === page.mainFrame(),
      );
      consumed = true;
      const photo=systemItem===117?await mrsOriginalPhotoMultipart(request.postDataBuffer(),request.headers()['content-type']||'',file,bytes):null;
      if(!photo)await verifyMrsMultipart(request.postDataBuffer(),request.headers()['content-type']||'',file,bytes);
      await check();
      require(!closed);
      if(recoveredProof){
        photo?.body.fill(0);proof=structuredClone(recoveredProof);
        if(record)await record(structuredClone(proof));
        // UI만 이전 파일 참조에 재연결한다. 같은 파일을 외부로 다시 전송하지 않는다.
        await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':MRS_ORIGIN,'access-control-allow-credentials':'true'},body:JSON.stringify({fileUid:proof.uid,originalFileName:proof.name})});delivered=true;return;
      }
      let response;
      try{const headers={...request.headers()};delete headers['content-length'];
        if(photo)headers['content-type']=photo.contentType;
        response=await route.fetch({maxRedirects:0,timeout:20000,...(photo?{headers,postData:photo.body}:{})});
      }finally{photo?.body.fill(0);}
      require(response.status() === 200, "PC_MRS_UPLOAD_FAILED");
      const raw = await response.body();
      require(raw.length <= 64000);
      const result = JSON.parse(raw.toString());
      require(typeof result.fileUid === "string" &&
        result.fileUid.length > 0 &&
        result.fileUid.length < 500 &&
        result.originalFileName ===
          file.name, "PC_MRS_UPLOAD_RESPONSE_INVALID");
      proof = {
        uid: result.fileUid,
        name: result.originalFileName,
        size: bytes.length,
        sha256: file.sha256,
        systemItem,
      };
      // UI 변경이나 앱 종료 전에 보호 원장에 전송 결과를 남겨 중복 업로드를 막는다.
      if (record) await record(structuredClone(proof));
      await route.fulfill({ response, body: raw });
      delivered=true;
    } catch (e) {
      error = e;
      await route.abort().catch(() => {});
    }
  };
  await page.context().route("**/*", handler);
  return {
    async verify() {
      const until = Date.now() + 22000;
      while (Date.now() < until && !delivered && !error)
        await new Promise((r) => setTimeout(r, 100));
      if (error) throw error;
      require(proof&&delivered, "PC_MRS_UPLOAD_UNCONFIRMED");
      return structuredClone(proof);
    },
    proof: () => proof && structuredClone(proof),
    async close() {
      closed = true;
      await page.context().unroute("**/*", handler);
    },
  };
}
