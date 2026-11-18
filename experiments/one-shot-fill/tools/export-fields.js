// 시험용 앱(JOBIS_DEBUG_PAGE)의 보호 저장소에서 한 작업의 칸 목록과 정답 연결을 뽑는다. 읽기만 한다.
// usage: JOB=<작업 앞 8자> node main-eval.mjs export-fields.js out.json  (main-eval이 __JOB__을 바꿔 넣지 않으므로 아래 상수를 고쳐 쓴다)
const JOB='__JOB__';
const {app,safeStorage}=process.mainModule.require('electron');const fs=process.mainModule.require('node:fs'),path=process.mainModule.require('node:path');
const dir=path.join(app.getPath('userData'),'automation-protected');const names=fs.readdirSync(dir);
const file=names.find(n=>n.startsWith('generic-job-'+JOB));if(!file)return JSON.stringify({error:'NO_JOB'});
const id=file.slice(12,-4);const dec=async f=>JSON.parse((await safeStorage.decryptStringAsync(fs.readFileSync(path.join(dir,f)))).result);
const journal=await dec(file);const fields=journal.coverage.fields;
const obs=new Map();
const read=async seq=>{if(obs.has(seq))return obs.get(seq);const f='generic-observation-'+id+'-'+String(seq).padStart(4,'0')+'.enc';
  const v=fs.existsSync(path.join(dir,f))?(await dec(f)).request.elements:null;obs.set(seq,v);return v;};
const norm=s=>String(s??'').replace(/\s+/g,' ').trim();
const out=[];let matched=0;
const bySeq=new Map();for(const f of fields){if(!bySeq.has(f.firstSeen))bySeq.set(f.firstSeen,[]);bySeq.get(f.firstSeen).push(f);}
for(const [seq,list] of [...bySeq].sort((a,b)=>a[0]-b[0])){
  // 처음 보인 순번의 관찰에서, 화면 순서대로 이름이 같은 요소를 차례로 짝짓는다.
  let elements=await read(seq)??await read(seq+1)??[];let at=0;
  for(const f of list){let hit=null;for(let i=at;i<elements.length;i++)if(norm(elements[i].name).slice(0,160)===norm(f.label)){hit=elements[i];at=i+1;break;}
    if(hit)matched++;
    out.push({label:f.label,required:!!f.required,kind:f.kind,status:f.status,firstSeen:f.firstSeen,
      material:f.materialRef??null,
      context:hit?norm(hit.context):null,tag:hit?.tag??null,role:hit?.role??null,type:hit?.type??null,
      options:hit?(hit.options??[]).map(o=>typeof o==='string'?o:o.label??o.text??'').filter(Boolean).slice(0,80):[],
      limits:hit?.limits??[],accept:hit?.accept??[],matchedElement:!!hit});}
}
return JSON.stringify({job:JOB,phase:journal.phase,sequence:journal.sequence,fields:out,matched,total:fields.length});
