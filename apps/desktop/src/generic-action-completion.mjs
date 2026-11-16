import { genericDigest } from './generic-action-policy.mjs';
import { genericFilePurposes } from './generic-action-executor.mjs';
import { genericFilePurposeEvidence } from './generic-file-purpose.mjs';

const signature=meta=>genericDigest({tag:meta.tag,type:meta.type,role:meta.role,name:meta.name,context:meta.context});
const empty=meta=>Array.isArray(meta.state)?!meta.state.length:meta.state&&typeof meta.state==='object'?
  meta.state.value==='':meta.state===''||meta.state===false||meta.state===null;

/** 저장 버튼을 누르기 전의 진단이다. 파일을 골라 넣거나 자료 매칭을 대신하지 않는다. */
export async function inspectGenericCompletion({snapshot,expectations=[],approvedMaterials=[],coverage}){
  const missingRequired=[],mismatchedApproved=[],pendingUploads=[],unresolvedFiles=[];
  const approvedFiles=approvedMaterials.filter(item=>item.kind==='file');
  for(const target of snapshot.targets.values()){
    const meta=target.meta,field={elementRef:target.element.ref,label:meta.name.slice(0,160)};
    if(meta.required&&empty(meta)){
      const selectedSibling=meta.type==='radio'&&await target.handle.evaluate(element=>
        element.name&&[...element.getRootNode().querySelectorAll('input[type="radio"]')].some(other=>other.name===element.name&&other.form===element.form&&other.checked))||
        meta.role==='radio'&&typeof target.protocolBinding?.name==='string'&&(target.protocolBinding.basic||target.protocolBinding.complex)&&
        [...snapshot.targets.values()].some(other=>other.frame===target.frame&&other.protocolBinding?.name===target.protocolBinding.name&&
          other.meta.role==='radio'&&!other.meta.disabled&&other.meta.state===true);
      if(!selectedSibling)missingRequired.push({...field,kind:meta.type==='file'?'file':'field'});
    }
    const matchesExpectation=(item,candidate)=>item.fieldKey&&coverage?
      coverage.field(snapshot,candidate.element.ref)?.fieldKey===item.fieldKey:signature(item.surface)===signature(candidate.meta);
    for(const expected of expectations.filter(item=>item.pageUrl===snapshot.pageUrl&&matchesExpectation(item,target))){
      const matches=[...snapshot.targets.values()].filter(item=>matchesExpectation(expected,item));
      if(matches.length!==1||genericDigest(meta.state)!==expected.stateSha256)
        mismatchedApproved.push({...field,materialRef:expected.materialRef,reason:matches.length!==1?'ambiguous':'changed'});
    }
    if(meta.type==='file'){
      const busy=await target.handle.evaluate(element=>{
        const root=element.closest('fieldset,[role="group"]')??element.parentElement;
        return !!root&&[root,...root.querySelectorAll('[aria-busy="true"],progress,[role="progressbar"]')].some(item=>
          item.checkVisibility({visibilityProperty:true,opacityProperty:true})&&(item.getAttribute('aria-busy')==='true'||
          item.tagName==='PROGRESS'&&(!item.hasAttribute('value')||item.value<item.max)||item.getAttribute('role')==='progressbar'&&
          // 0%에 멈춰 있는 진행 막대는 아직 시작하지 않은 대기 상태다. 진행 중으로 보면 빈 첨부 칸의 재검토를 건너뛴다(2026-11-14 토스 첨부 영역).
          (!item.hasAttribute('aria-valuenow')||Number(item.getAttribute('aria-valuenow'))>0&&
            Number(item.getAttribute('aria-valuenow'))<Number(item.getAttribute('aria-valuemax')??100))));
      });
      if(busy)pendingUploads.push(field);
      if(empty(meta)){
        const purposes=genericFilePurposes(meta),candidates=approvedFiles.filter(file=>purposes.includes(genericFilePurposeEvidence({
          ...file,purpose:String(file.purpose??'').toUpperCase()}).derivedPurpose));
        unresolvedFiles.push({...field,required:meta.required,approvedCandidateCount:candidates.length,
          reason:candidates.length?'approved_material_not_matched':'no_confirmed_material_match'});
      }
    }
  }
  return {schemaVersion:'generic-completion.v1',missingRequired,mismatchedApproved,pendingUploads,unresolvedFiles,
    approvedFileCount:approvedFiles.length,blocked:!!(missingRequired.length||mismatchedApproved.length||pendingUploads.length||
      unresolvedFiles.some(item=>item.approvedCandidateCount>0))};
}
