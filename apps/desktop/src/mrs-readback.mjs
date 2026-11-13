import {mrsComplexCatalog,mrsMajorFields} from './mrs-complex-fields.mjs';
import {mrsBasicCatalog} from './mrs-basic-fields.mjs';
import {mrsHash,mrsTarget,mrsFileBinding} from './mrs-transfer.mjs';
import {normalizeMrs,mrsDraftManifest,readMrsState} from './mrs-draft-state.mjs';

const require=(ok)=>{if(!ok)throw Error('PC_DRAFT_RECHECK_UNSUPPORTED');};
const keyFor=path=>'mrs-'+mrsHash(path.join('.')).slice(0,24);

/** 예전 작업에는 임시 로컬 경로 목록이 없을 수 있다. 현재 양식의 허용 경로와 승인 해시를 대조한다. */
export function mrsReadbackFields(state,target,preparation,approval){
  require(preparation.adapterId==='mrs-step.v1'&&preparation.sectorId===target.step);
  const possible=new Map();
  const add=field=>{
    const key=keyFor(field.path);require(!possible.has(key));possible.set(key,{...field,key});
  };
  if(target.step==='1'){
    for(const basic of mrsBasicCatalog(state.config))add({path:basic.path,kind:'TEXT',basic});
    for(const q of preparation.questions.filter(q=>q.kind==='FILE_REFERENCE')){
      require(q.kind==='FILE_REFERENCE'&&q.purpose==='PHOTO');
      const binding=mrsFileBinding(state.config,{label:q.label,filePurpose:q.purpose});
      add({path:binding.path,kind:'FILE_REFERENCE',size:q.size,photo:true});
    }
  }else if(target.step==='2'){
    for(const group of mrsComplexCatalog(state.config))for(let row=0;row<100;row++){
      const nested=state.answer.stepResumeItemAnswerDto[group.path]?.[row]?.[group.majorPath]||[];
      require(Array.isArray(nested)&&nested.length<=20);
      for(const spec of [...group.fields,...nested.flatMap((_,i)=>mrsMajorFields(group,i))])
        add({path:[group.path,String(row),...spec.path.split('.')],kind:'TEXT',complex:spec});
    }
    for(const q of preparation.questions.filter(q=>q.kind==='FILE_REFERENCE')){
      const binding=mrsFileBinding(state.config,{label:q.label,filePurpose:q.purpose});
      add({path:binding.path,kind:'FILE_REFERENCE',size:q.size});
    }
  }else if(target.step==='3'){
    for(let row=0;row<100;row++)for(const field of ['educationName','organization','comment','time'])
      add({path:['educationAnswers',String(row),field],kind:'TEXT',numeric:field==='time'});
  }else if(target.step==='4'){
    const base=['selfIntroductionGroupAnswer','additionalQuestionAnswers','questionDescriptiveAnswerList'];
    const data=normalizeMrs(state.answer.stepResumeItemAnswerDto);
    for(const [q,parts] of Object.entries(base.reduce((v,k)=>v?.[k],data)||{})){
      require(/^questionSn-[1-9][0-9]*$/.test(q)&&parts&&typeof parts==='object');
      for(const c of Object.keys(parts)){require(/^contentSn-[1-9][0-9]*$/.test(c));add({path:[...base,q,c],kind:'TEXT'});}
    }
  }else require(false);
  const expected=approval?.after?.fields;
  require(Array.isArray(expected)&&expected.length>0&&expected.length<=30&&new Set(expected.map(f=>f.key)).size===expected.length);
  return expected.map(f=>{
    const field=possible.get(f.key);require(field&&field.kind===f.kind);
    if(f.kind==='FILE_REFERENCE')require(field.size===f.size);
    return field;
  });
}

export async function readMrsRecheck(session,job){
  const target=mrsTarget(job.applicationUrl);
  if(session.page.url()!==target.pageUrl)throw Error('PC_DRAFT_RECHECK_LOGIN_REQUIRED');
  const state=await readMrsState(session.page,target);
  return mrsDraftManifest(state,target,mrsReadbackFields(state,target,job.preparation,job.approval));
}
