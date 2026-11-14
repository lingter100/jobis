// 사용자가 확인 필요 칸에 직접 준 답을 이 PC에 기억해 두고, 다음에 같은 이름의 칸이 나오면 묻기 전에 먼저 넣는다.
// (2026-11-13 사용자 결정) 보호 저장소에 계정별로 보관한다. 서버나 모델로 보내지 않는다.
const STORE_KEY='user-input-memory';
const LIMIT=300;

/** 칸 이름과 종류로 만든 기억 키. 공백·구두점·필수 표시의 차이는 같은 칸으로 본다. */
export function genericInputMemoryKey(item){
  const clean=value=>String(value??'').toLowerCase().replace(/[\s·:()\[\]*]+/g,'');
  const label=clean(item?.label).replace(/필수$/,'').slice(0,160);
  // 묶음 이름이 있으면 키에 넣는다. 이름만 같은 다른 묶음의 칸(대학교·대학원의 '평점', '주전공')에 같은 답을 넣지 않는다
  // (2026-11-14 그리팅 다우데이타: 대학교 묶음에 준 답이 쓰지 않는 대학원 묶음에도 들어감).
  const context=clean(item?.context).slice(0,80);
  return label?(item.kind==='select'?'select:':'text:')+(context?context+'/':'')+label:'';
}

async function load(store,ownerId){
  const row=await store.read(STORE_KEY).catch(()=>null);
  return row?.schema==='user-input-memory.v1'&&row.ownerId===ownerId&&row.answers&&typeof row.answers==='object'?row.answers:{};
}

/**
 * 확인 필요 목록 가운데 기억한 답이 있는 칸의 입력값을 돌려준다.
 * 고르는 칸은 지금 화면의 선택지에 같은 글자가 있을 때만 쓴다. 이번 작업에서 이미 한 번 시도한 칸(tried)은 다시 넣지 않는다.
 */
export async function recallGenericUserInputs({store,ownerId,items,tried=[]}){
  const answers=await load(store,ownerId),recalled=[];
  for(const item of items){
    if(item.kind==='file'||tried.includes(item.fieldKey))continue;
    const remembered=answers[genericInputMemoryKey(item)];
    if(typeof remembered?.text!=='string'||!remembered.text.trim())continue;
    if(item.kind==='select'&&item.options?.length&&!item.options.includes(remembered.text))continue;
    recalled.push({fieldKey:item.fieldKey,text:remembered.text});
  }
  return recalled;
}

/** 사용자가 준 값 가운데 실제로 칸에 들어간 것(filledKeys)만 기억한다. */
export async function rememberGenericUserInputs({store,ownerId,items,inputs,filledKeys}){
  const byKey=new Map(items.map(item=>[item.fieldKey,item])),answers=await load(store,ownerId);let changed=false;
  for(const input of inputs){
    const item=byKey.get(input.fieldKey),key=item&&genericInputMemoryKey(item);
    if(!key||item.kind==='file'||!filledKeys.includes(input.fieldKey)||typeof input.text!=='string'||!input.text.trim()||input.text.length>2000)continue;
    answers[key]={text:input.text.trim(),at:new Date().toISOString()};changed=true;
  }
  if(!changed)return 0;
  // 오래된 것부터 버려 크기를 제한한다.
  const kept=Object.entries(answers).sort((a,b)=>String(b[1].at).localeCompare(String(a[1].at))).slice(0,LIMIT);
  await store.write(STORE_KEY,{schema:'user-input-memory.v1',ownerId,answers:Object.fromEntries(kept)});
  return kept.length;
}
