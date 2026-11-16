import { genericDigest,genericHash,genericRequire } from './generic-action-policy.mjs';
import { genericFilePurposeEvidence } from './generic-file-purpose.mjs';

const MAX_FILES=8,MAX_FILE_BYTES=10*1024*1024,MAX_TOTAL_BYTES=MAX_FILES*MAX_FILE_BYTES;

/** 중앙이 확정한 파일 집합만 받는다. 같은 종류의 다른 자료를 PC가 임의로 추가하지 않는다. */
export function genericFileSelection(material,meta,context,purposes){
  const grouped=Object.hasOwn(material,'files'),items=grouped?material.files:[material];
  genericRequire(!grouped||meta.multiple,'PC_GENERIC_FILE_GROUP_NOT_ALLOWED');
  genericRequire(Array.isArray(items)&&items.length>0&&items.length<=MAX_FILES,'PC_GENERIC_FILE_GROUP_INVALID');
  if(grouped){
    const {files,...primary}=material;
    genericRequire(genericDigest(primary)===genericDigest(items[0]),'PC_GENERIC_FILE_GROUP_PRIMARY_CHANGED');
  }
  const refs=new Set(),hashes=new Set(),names=new Set();let total=0;
  for(const item of items){
    const file=item?.file;
    genericRequire(item?.kind==='file'&&item.approved===true&&item.ownerId===context.ownerId&&item.jobId===context.jobId&&
      typeof item.materialRef==='string'&&item.materialRef&&typeof item.revision==='string'&&item.revision&&
      /^[a-f0-9]{64}$/.test(item.sha256)&&!Object.hasOwn(item,'files'),'PC_GENERIC_MATERIAL_NOT_AUTHORIZED');
    genericRequire(file&&Number.isSafeInteger(file.sizeBytes)&&file.sizeBytes>0&&file.sizeBytes<=MAX_FILE_BYTES&&
      file.sha256===item.sha256&&typeof file.name==='string'&&file.name.length>0&&file.name.length<=200&&
      !/[\x00-\x1f\\/]/.test(file.name)&&['image/png','image/jpeg','application/pdf'].includes(file.mimeType),'PC_GENERIC_FILE_CHANGED');
    genericRequire(!refs.has(item.materialRef)&&!hashes.has(item.sha256)&&!names.has(file.name.toLowerCase()),'PC_GENERIC_DUPLICATE_FILE');
    refs.add(item.materialRef);hashes.add(item.sha256);names.add(file.name.toLowerCase());total+=file.sizeBytes;
    genericRequire(total<=MAX_TOTAL_BYTES,'PC_GENERIC_FILE_GROUP_TOO_LARGE');
    const purpose=genericFilePurposeEvidence(item).derivedPurpose;
    // 첨부칸 이름이 용도를 둘 이상 적은 경우(예: "이력서 및 경력기술서")에도, 승인 파일의 용도가 그중 하나면 그 칸에 넣는다.
    genericRequire(purposes.length>0&&purposes.includes(purpose),'PC_GENERIC_FILE_PURPOSE_UNCONFIRMED');
    genericRequire(!meta.accept.length||meta.accept.some(accept=>accept.startsWith('.')?file.name.toLowerCase().endsWith(accept):
      accept.endsWith('/*')?file.mimeType.startsWith(accept.slice(0,-1)):accept===file.mimeType),'PC_GENERIC_FILE_TYPE_MISMATCH');
  }
  return items;
}

/** FileList의 실제 bytes를 읽는다. 파일명만 같다는 이유로 원본 일치로 처리하지 않는다. */
export async function inspectGenericSelectedFiles(handle){
  return handle.evaluate(async(element,{maxFiles,maxBytes})=>{
    const files=[...element.files];
    if(files.length>maxFiles||files.reduce((sum,file)=>sum+file.size,0)>maxBytes)return null;
    const result=[];
    for(const file of files){
      const bytes=new Uint8Array(await file.arrayBuffer());
      try{const digest=await crypto.subtle.digest('SHA-256',bytes);
        result.push({name:file.name,sizeBytes:file.size,mimeType:file.type,sha256:[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('')});
      }finally{bytes.fill(0);}
    }
    return result;
  },{maxFiles:MAX_FILES,maxBytes:MAX_TOTAL_BYTES});
}

export function genericFilesMatch(actual,items){
  if(!Array.isArray(actual)||actual.length!==items.length)return false;
  const expected=new Map(items.map(item=>[item.sha256,item.file]));
  return new Set(actual.map(file=>file.sha256)).size===actual.length&&actual.every(file=>{
    const original=expected.get(file.sha256);return original&&original.name===file.name&&original.sizeBytes===file.sizeBytes&&original.mimeType===file.mimeType;
  });
}

/** 브라우저 안에서 실행한다. 입력·재조회가 같은 독립 첨부 경계를 사용한다. */
export function genericAttachmentRegion(element){
  let region=null;
  for(let parent=element.parentElement;parent&&!['BODY','HTML'].includes(parent.tagName);parent=parent.parentElement){
    const inputs=[...parent.querySelectorAll('input[type="file"]')];
    if(inputs.length!==1||inputs[0]!==element)break;
    region=parent;if(parent.matches('fieldset,[role="group"],form'))break;
  }
  return region;
}

/** 기존 서버 첨부로 보이는 항목이 있으면 FileList가 비어 있어도 재업로드하지 않는다. */
export async function assertGenericAttachmentAreaEmpty(target){
  const scope=await target.handle.evaluateHandle(genericAttachmentRegion);
  try{
    genericRequire(scope.asElement(),'PC_GENERIC_ATTACHMENT_AREA_AMBIGUOUS');
    const state=await scope.evaluate(region=>{
      const occupied=[...region.querySelectorAll('a[href],img,[role="status"],output')].some(item=>item.checkVisibility({visibilityProperty:true,opacityProperty:true})&&
        (item.tagName==='IMG'&&item.complete&&item.naturalWidth>0||item.tagName==='A'&&
          (/\.(?:pdf|png|jpe?g|docx?|hwp|hwpx|zip)(?:$|[?#])/i.test(item.textContent.trim())||
            // 글자가 '다운로드'뿐인 링크는 회사가 올려 둔 작성 양식일 수 있다. 올린 첨부는 파일 이름을 보여 주거나 지우는 단추가 같은 줄에 있다.
            // 그런 링크는 같은 줄(두 단계 위까지)에 단추가 있을 때만 기존 첨부로 본다
            // (2026-11-14 그리팅 GS ITM: 이력서 묶음의 양식 내려받기 링크를 기존 첨부로 오인해 승인 이력서를 올리지 못함).
            (item.hasAttribute('download')||/\bdownload\b|다운로드|첨부\s*파일/i.test(item.getAttribute('aria-label')??item.textContent))&&
              (!/^(?:다운로드|내려받기|download)$/i.test(item.textContent.trim())||
                !!(item.parentElement?.querySelector('button,[role="button"]')||item.parentElement?.parentElement?.querySelector(':scope > button,:scope > [role="button"],:scope > * > button'))))||
          (item.getAttribute('role')==='status'||item.tagName==='OUTPUT')&&
            /첨부됨|업로드\s*완료|등록된\s*파일|\battached\b|\buploaded\b/i.test(item.textContent)&&
            /[^\s./]+\.(?:pdf|png|jpe?g|docx?|hwp|hwpx|zip)(?:$|\s|[?#])/i.test(item.textContent.trim())));
      return occupied?'occupied':'clear';
    });
    genericRequire(state==='clear','PC_GENERIC_EXISTING_ATTACHMENT_REQUIRES_REVIEW');
  }finally{await scope.dispose();}
}

export async function loadGenericFileBytes(items,resolveFile,request,signal){
  const payloads=[];
  try{
    for(const item of items){
      signal?.throwIfAborted();const buffer=await resolveFile(item,request,signal);
      payloads.push({name:item.file.name,mimeType:item.file.mimeType,buffer});
      genericRequire(Buffer.isBuffer(buffer)&&buffer.length===item.file.sizeBytes&&genericHash(buffer)===item.sha256,'PC_GENERIC_FILE_CHANGED');
    }
    return payloads;
  }catch(error){for(const item of payloads)if(Buffer.isBuffer(item.buffer))item.buffer.fill(0);throw error;}
}
