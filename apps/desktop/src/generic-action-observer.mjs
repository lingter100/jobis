import { randomUUID } from 'node:crypto';
import { describeDateSegments,dateSegmentsMeta } from './generic-date-segments.mjs';
import { describeCalendarTrigger,calendarTriggerMeta } from './generic-calendar-trigger.mjs';
import { describeAddressSearch,addressSearchMeta,ADDRESS_SEARCH_PATTERN } from './generic-address-search.mjs';
import { genericDigest, genericOrigin, genericRequire } from './generic-action-policy.mjs';

const NESTED_CONTROL='input,textarea,select,button,a[href],summary,[contenteditable],[role="textbox"],[role="combobox"],[role="button"],[role="link"],[role="option"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="radio"],[onclick],[tabindex="0"]';
const SELECTOR = 'input,textarea,select,button,a[href],summary,[contenteditable="true"],[role="button"],[role="link"],[role="textbox"],[role="combobox"],[role="option"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="radio"],'+
  `:is([onclick],[tabindex="0"]):not(:has(:is(${NESTED_CONTROL})))`;

/** 회사명·정답 위치 없이 현재 DOM/ARIA만 읽는 브라우저 함수. */
export function describeGenericElement(element) {
  const text = node => (node?.innerText ?? node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const labelText = node => {const copy=node.cloneNode(true);copy.querySelectorAll('input,textarea,select,[contenteditable],script,style,[role="listbox"],[role="option"],datalist,output,[role="status"],[hidden],[aria-hidden="true"]').forEach(child=>child.remove());
    // 저장 후 붙은 명시 다운로드 표시는 파일 문항의 이름이 아니다. 일반 안내 링크는 보존한다.
    if(element.type==='file')copy.querySelectorAll('a[download]').forEach(child=>child.remove());return text(copy);};
  const root = element.getRootNode(), document = element.ownerDocument;
  const named = attribute => (element.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean)
    .map(id => text(root.getElementById?.(id) ?? document.getElementById(id))).filter(Boolean).join(' ');
  const labels = [...(element.labels ?? [])];
  const tag = element.tagName.toLowerCase(), nativeType = (element.type ?? '').toLowerCase();
  // form 소유자가 없는 button의 기본 submit 표기는 실제 양식 제출 기능이 아니다.
  // 실제 form 연결과 제출 문구/네트워크 검사는 실행 시에도 다시 확인한다.
  const type=tag==='button'&&nativeType==='submit'&&!element.form?'button':nativeType;
  const fileLabel=tag==='label'?element:element.closest('label');
  let filePickerAlias=type!=='file'&&fileLabel?.control?.type==='file';
  const role = element.getAttribute('role') ?? (element.isContentEditable?'textbox':'');
  // 파일 입력 하나만 품은 작은 영역의 '파일 첨부' 단추·끌어다 놓기 영역은 그 파일 입력의 대체 표시다. 누르면 파일 선택 창만 뜨고
  // 진행이 없어 모델이 같은 누르기를 되풀이한다(2026-11-14 토스 '파일 첨부 (최대 50MB)': PC_GENERIC_CLICK_NO_PROGRESS).
  if(!filePickerAlias&&type!=='file'&&(tag==='button'||role==='button')&&
      /파일|첨부|upload|attach|browse/i.test((element.getAttribute('aria-label')||'')+' '+(element.innerText||''))){
    for(let box=element.parentElement,depth=0;box&&depth<2;box=box.parentElement,depth++){
      const files=box.querySelectorAll('input[type="file"]').length;
      if(files>1)break;
      if(files===1&&box.querySelectorAll('button,[role="button"]').length===1&&
        box.querySelectorAll('input:not([type="hidden"]):not([type="file"]),textarea,select').length===0){filePickerAlias=true;break;}
    }
  }
  const genericInteraction=!['input','textarea','select','button','a','summary'].includes(tag)&&!element.isContentEditable&&
    !['button','link','textbox','combobox','option','tab','menuitem','checkbox','radio'].includes(role)&&
    (element.hasAttribute('onclick')||element.getAttribute('tabindex')==='0');
  const nested='input,textarea,select,button,a[href],summary,[contenteditable],[role="textbox"],[role="combobox"],[role="button"],[role="link"],[role="option"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="radio"],[onclick],[tabindex="0"]';
  const genericContainer=genericInteraction&&!!(element.querySelector(nested)||element.shadowRoot?.querySelector(nested));
  const caption=genericInteraction&&!genericContainer?labelText(element):'';
  // label/ARIA를 빠뜨린 양식의 폭 측정용 복제 제목은, 바로 옆의 실제 제목과
  // 같은 경우에만 사용한다. 단일 입력의 제목과 여러 선택지의 그룹을 구분한다.
  let mirrored=null;
  for(let box=element.parentElement,depth=1;box&&depth<=8;box=box.parentElement,depth++){
    if(['BODY','HTML','FORM','MAIN'].includes(box.tagName))break;
    const mirror=box.querySelector(':scope > span[aria-hidden="true"]');
    const titles=mirror?.nextElementSibling?.querySelectorAll(':scope > p')??[];
    if(!mirror||titles.length!==1)continue;
    const title=titles[0],heading=text(title),copy=(mirror.textContent??'').replace(/\s+/g,' ').trim();
    if(!heading||heading.length>200||heading!==copy||title.closest('[hidden],[inert],[aria-hidden="true"]')||
      !title.checkVisibility({visibilityProperty:true,opacityProperty:true}))break;
    const controls=[...box.querySelectorAll('input:not([type="hidden"]),textarea,select,[contenteditable="true"]')];
    mirrored={heading,node:box,single:controls.length===1&&controls[0]===element,
      required:[...title.parentElement.querySelectorAll('span')].some(node=>text(node)==='*')};
    // 폭 측정용 제목과 실제 제목이 같고 파일이 하나인 영역만 연결한다.
    // 같은 파일의 선택 버튼을 click과 upload 두 후보로 중복 노출하지 않는다.
    if(controls.length===1&&controls[0].type==='file'&&(tag==='button'||role==='button')){
      const pickers=[...box.querySelectorAll('button,[role="button"]')].filter(node=>
        node.checkVisibility({visibilityProperty:true,opacityProperty:true})&&
        /^(?:첨부파일\s*추가|파일\s*(?:첨부|추가|선택)|(?:upload|attach|choose|select)\s*(?:a\s*)?file)$/i.test(text(node)));
      if(pickers.length===1&&pickers[0]===element)filePickerAlias=true;
    }
    break;
  }
  // 숨긴 native 파일 입력을 품은 하나의 클릭 영역이다. 다른 입력/파일과
  // 섞인 상위 영역까지 올라가거나 숨겨진 영역을 새 입력칸으로 만들지 않는다.
  let fileSurface=null;
  if(type==='file'&&!labels.length){
    if(mirrored?.single)fileSurface={name:mirrored.heading,description:'',required:mirrored.required};
    const box=element.closest('[role="button"],[tabindex="0"]');
    if(box&&box!==element&&!box.closest('[hidden],[inert],[aria-hidden="true"]')&&
      box.checkVisibility({visibilityProperty:true,opacityProperty:true})){
      const inputs=[...box.querySelectorAll('input,select,textarea,[contenteditable="true"]')];
      const captions=[...box.querySelectorAll('p,span')].filter(node=>!node.children.length&&
        node.checkVisibility({visibilityProperty:true,opacityProperty:true})&&
        !node.closest('[hidden],[inert],[aria-hidden="true"]')).map(text);
      const names=[...new Set(captions.filter(value=>value.length<=100&&
        /(?:사진|파일|문서|서류|첨부|photo|file|document).*(?:등록|첨부|추가|선택|업로드|upload|attach|choose)|(?:upload|attach|choose).*(?:photo|file|document)/i.test(value)))];
      if(inputs.length===1&&inputs[0]===element&&names.length===1)
        fileSurface={name:names[0],description:captions.filter(value=>value!==names[0]).join(' '),required:captions.some(value=>/^(?:필수|\*|required)$/i.test(value))};
    }
  }
  // for·ARIA 연결 없이 label과 입력칸을 같은 작은 영역에 둔 양식(예: <div><label>이메일</label><div><input></div></div>).
  // 그 영역에 입력칸이 이것 하나, label이 하나뿐일 때만 그 label을 이름으로 쓴다.
  // 여러 칸이 한 제목을 나눠 쓰거나 label이 다른 칸에 연결돼 있으면 쓰지 않는다(어느 칸의 이름인지 보장할 수 없다).
  let nearLabel='',nearLabelNode=null;
  if(!labels.length&&(tag==='textarea'||tag==='select'||tag==='input'&&['text','search','email','tel','url','number','date','month',''].includes(nativeType))){
    let box=element.parentElement;
    for(let depth=1;box&&depth<=4;depth++,box=box.parentElement){
      if(['BODY','HTML','FORM','FIELDSET'].includes(box.tagName))break;
      const controls=box.querySelectorAll('input:not([type="hidden"]),textarea,select,[contenteditable="true"],[role="textbox"],[role="combobox"]');
      const found=box.querySelectorAll('label');
      if(controls.length!==1||controls[0]!==element||found.length>1)break;
      if(!found.length)continue;
      const candidate=found[0];
      if(candidate.control&&candidate.control!==element||candidate.closest('[hidden],[inert],[aria-hidden="true"]')||
        !candidate.checkVisibility({visibilityProperty:true,opacityProperty:true}))break;
      const value=labelText(candidate);
      if(value&&value.length<=200){nearLabel=value;nearLabelNode=candidate;}
      break;
    }
  }
  // 이름표가 연결되지 않은 파일 칸은 묶음(role=group)의 첫 글(제목이나 안내)을 이름으로 쓴다. 이름이 없으면 어떤 서류 칸인지 알 수 없어
  // 승인한 이력서·포트폴리오를 올리지 못한다(2026-11-14 그리팅 GS ITM: '이력서 *' 묶음 안의 이름 없는 파일 칸).
  const fileGroupName=type==='file'?(()=>{const box=element.closest('[role="group"]');if(!box)return '';
    const first=[...box.children].filter(node=>!node.contains(element)).map(node=>text(node)).find(Boolean)??'';
    return first.replace(/\s*\*\s*$/,'').slice(0,80);})():'';
  // 단추형 선택 칸의 aria-labelledby가 없는 요소를 가리키고, 이름표(label)는 칸을 감싼 묶음의 바로 아래에 따로 놓인 화면이 있다
  // (2026-11-15 그리팅 '병역사항': 이름이 보이는 글자 '선택'이 되어 무엇을 고르는 칸인지 알 수 없었고 저장한 병역 값을 넣지 못함).
  // 선택 칸이 하나뿐인 가까운 묶음의 이름표만 쓴다. 칸이 여럿인 묶음('전공')의 이름표는 어느 칸의 것인지 알 수 없어 쓰지 않는다.
  const comboGroupLabel=tag==='button'&&role==='combobox'?(()=>{
    for(let box=element.parentElement?.closest('[role="group"]'),depth=0;box&&depth<3;box=box.parentElement?.closest('[role="group"]'),depth++){
      if(box.querySelectorAll('[role="combobox"],input:not([type="hidden"]),textarea').length!==1)return '';
      const own=[...box.children].filter(node=>node.tagName==='LABEL'&&!node.contains(element)).map(node=>labelText(node)).find(Boolean);
      if(own)return own.slice(0,200);
    }
    return '';})():'';
  const name = named('aria-labelledby') || element.getAttribute('aria-label') || labels.map(labelText).join(' ') || nearLabel || fileGroupName || comboGroupLabel ||
    (['button','a','summary','option'].includes(tag) || ['button','link','option','tab','menuitem'].includes(role) ? text(element) : '') ||
    (mirrored?.single?mirrored.heading:'') || fileSurface?.name ||
    element.getAttribute('placeholder') || element.getAttribute('title') || (caption.length<=200?caption:'');
  // 필수 표시를 입력칸이 아니라 이름표에만 두는 화면이 있다(예: <label data-…-required-state>, 점은 CSS로 그림. 2026-11-14 토스).
  // 이 칸의 이름으로 쓴 label에 이름이 required를 담은 속성이 있고 값이 false가 아니면 필수로 본다.
  const labelRequired=[...labels,...(nearLabelNode?[nearLabelNode]:[])].some(node=>[...node.attributes].some(attribute=>
    /required/i.test(attribute.name)&&attribute.value.trim().toLowerCase()!=='false'));
  const fieldset = element.closest('fieldset');
  // 기간 단축 버튼은 별도 답변이 아니라 다른 날짜 값을 계산해 덮는 제어다.
  // 승인 날짜를 그대로 입력하는 작업에서는 자료 연결 없는 계산 버튼을 누르지 않는다.
  const dateScope=mirrored?.node??fieldset??element.closest('[role="group"]');
  const valueShortcut=(tag==='button'||role==='button')&&/^\d+\s*(?:년|개월|달|학기|주|일|years?|months?|semesters?|weeks?|days?)$/i.test(name.trim())&&
    !!dateScope&&[...dateScope.querySelectorAll('input')].some(e=>['date','month','datetime-local'].includes(e.type)||
      /date|yyyy|입학일|졸업일|입사일|퇴사일|시작일|종료일/i.test([e.name,e.placeholder,e.getAttribute('aria-label')].join(' ')));
  let group = text(fieldset?.querySelector(':scope > legend') ?? element.closest('[role="group"]')?.querySelector('legend,[role="heading"],h1,h2,h3,h4'));
  if(!group&&mirrored&&!mirrored.single)group=mirrored.heading;
  // 선택지(라디오·체크)의 이름은 선택값이고, 무엇을 묻는지는 묶음의 이름표에 있다. fieldset/legend가 없는 화면은
  // 묶음(role=radiogroup·group)의 aria-labelledby, aria-label, 바로 아래 label을 읽는다
  // (2026-11-14 그리팅: '대상/비대상'만 보여 어느 질문인지 모델이 알 수 없었다).
  if(!group&&(['radio','checkbox'].includes(role)||['radio','checkbox'].includes(type))){
    let box=element.parentElement?.closest('[role="radiogroup"],[role="group"]');
    for(let depth=0;box&&depth<3&&!group;depth++){
      const labelled=(box.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean).map(id=>root.getElementById?.(id)).filter(Boolean).map(node=>text(node)).join(' ');
      const own=[...box.children].filter(node=>node.tagName==='LABEL'&&!node.contains(element)).map(node=>text(node)).join(' ');
      group=(labelled||box.getAttribute('aria-label')||own||'').replace(/\s*\*\s*$/,'').replace(/\s+/g,' ').trim().slice(0,200);
      box=box.parentElement?.closest('[role="radiogroup"],[role="group"]');
    }
  }
  // 칸마다 role=group으로 감싸고, 여러 칸을 다시 role=group 묶음('고등학교', '대학교')으로 감싸는 화면이 있다. 칸 자신의 묶음에는
  // 제목 요소(legend·heading)가 없어 묶음 이름이 비고, 모델은 '학교명'·'졸업구분'이 어느 학력의 칸인지 알 수 없다
  // (2026-11-14 그리팅 다우데이타: 저장한 학력이 있는데도 학교명·졸업구분을 사용자에게 물음).
  // 칸이 둘 이상 든 가장 가까운 묶음의 첫 글(입력 칸이 없는 짧은 제목)을 묶음 이름으로 쓴다.
  if(!group){
    for(let box=element.parentElement?.closest('[role="group"]'),depth=0;box&&depth<4&&!group;box=box.parentElement?.closest('[role="group"]'),depth++){
      if(box.querySelectorAll('input,textarea,select,[role="combobox"]').length<2)continue;
      const first=[...box.children].find(node=>!node.contains(element)&&!node.querySelector('input,textarea,select,[role="combobox"]')&&text(node));
      const title=first?text(first).replace(/\s*\*\s*$/,'').trim():'';
      if(title&&title.length<=40)group=title;
    }
  }
  // 학력 묶음('대학교') 안에 다시 작은 묶음('입학구분', '평점', '전공')이 있으면 작은 묶음의 이름만 남아 어느 학력의 칸인지 사라진다
  // (2026-11-14 그리팅 다우데이타: 대학교 입학구분·주전공·전공계열을 저장한 값이 있는데도 물었고, 쓰지 않는 대학원 묶음의 같은 칸도 물음).
  // 바깥 묶음의 제목이 학교 구분이면 앞에 붙인다. 다른 종류의 바깥 제목은 붙이지 않는다.
  // 어학 묶음('공인외국어시험') 안의 작은 묶음('취득점수')도 같다. 바깥 제목이 없으면 점수 칸이 어느 구분의 칸인지 알 수 없어
  // 저장한 점수가 있는데도 물었다(2026-11-15 그리팅 다우데이타).
  if(group&&!/고등학교|대학교|대학원|외국어|어학/.test(group)){
    for(let box=element.parentElement?.closest('[role="group"]'),depth=0;box&&depth<6;box=box.parentElement?.closest('[role="group"]'),depth++){
      const first=[...box.children].find(node=>!node.contains(element)&&!node.querySelector('input,textarea,select,[role="combobox"]')&&text(node));
      const title=first?text(first).replace(/\s*\*\s*$/,'').trim():'';
      if(title.length<=12&&/^(?:고등학교|대학교|대학원)|외국어\s*시험|어학/.test(title)){group=(title+' '+group).slice(0,200);break;}
    }
  }
  if(role==='option'){
    const list=element.closest('[role="listbox"]');
    const controls=list?.id?[...root.querySelectorAll('[role="combobox"]')].filter(control=>
      ['aria-controls','aria-owns'].some(attribute=>(control.getAttribute(attribute)??'').split(/\s+/).includes(list.id))):[];
    if(controls.length===1){const control=controls[0],controlName=control.getAttribute('aria-label')||[...(control.labels??[])].map(labelText).join(' ');
      group=[group,controlName].filter(Boolean).join(' / ');}
  }
  // 라디오는 선택지마다 따로 읽히지만 필수 표시는 묶음의 이름표에만 있다(2026-11-15 그리팅 모두닥 '공고를 처음 접한 곳',
  // GS ITM '모집 분야': 필수인데 선택지가 모두 선택 칸으로 읽혀 묻지도 채우지도 않고 끝남). 같은 묶음을 알아볼 표식(choiceGroup)을 남기고,
  // 묶음 이름표가 필수이고 아직 아무것도 고르지 않았을 때만 선택지를 필수로 본다. 하나를 고른 뒤에는 나머지 선택지가 빈 필수 칸으로 남지 않는다.
  let choiceGroup='',groupRequired=false;
  if(role==='radio'||type==='radio'){
    const radioGroup=element.closest('[role="radiogroup"]');
    choiceGroup=type==='radio'&&element.name?'name:'+element.name:
      radioGroup?'rg:'+(radioGroup.id||[...root.querySelectorAll('[role="radiogroup"]')].indexOf(radioGroup)):'';
    const selected=type==='radio'&&element.name?[...root.querySelectorAll('input[type="radio"]')].some(other=>other.name===element.name&&other.form===element.form&&other.checked):
      radioGroup?[...radioGroup.querySelectorAll('[role="radio"]')].some(other=>other.getAttribute('aria-checked')==='true'):true;
    for(let box=element.parentElement?.closest('[role="radiogroup"],[role="group"],fieldset'),depth=0;choiceGroup&&!selected&&box&&depth<3;
      box=box.parentElement?.closest('[role="radiogroup"],[role="group"],fieldset'),depth++){
      if(box.getAttribute('aria-required')==='true'){groupRequired=true;break;}
      const captions=[...(box.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean).map(id=>root.getElementById?.(id)).filter(Boolean),
        ...[...box.children].filter(node=>['LABEL','LEGEND'].includes(node.tagName)&&!node.contains(element))];
      if(!captions.length)continue;
      // 파일·긴 글·선택 목록이 함께 든 묶음의 이름표는 그 칸의 것이다('이력서 *' 묶음 안의 파일/URL 전환 단추).
      groupRequired=!box.querySelector('input[type="file"],textarea,select,[role="combobox"]')&&captions.some(node=>/\*\s*$/.test(text(node))||
        [...node.attributes].some(attribute=>/required/i.test(attribute.name)&&attribute.value.trim().toLowerCase()!=='false'));
      // 여러 칸이 든 이력 묶음(예: '대학원') 안의 라디오는 그 묶음을 쓸 때만 필수다. 묶음의 글 칸이 모두 비어 있으면 쓰지 않는 묶음이므로
      // 필수로 보지 않는다(2026-11-15 그리팅 다우데이타: 저장한 이력에 없는 대학원의 입학구분·주/야간 구분을 필수로 물음).
      for(let block=box.parentElement?.closest('[role="group"],fieldset'),level=0;groupRequired&&block&&level<6;block=block.parentElement?.closest('[role="group"],fieldset'),level++){
        const inputs=[...block.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([type="file"]),textarea')];
        if(inputs.length<3)continue;
        if(inputs.every(input=>!input.value))groupRequired=false;
        break;
      }
      break;
    }
  }
  // 이력 묶음(카드)의 칸은 이름 끝의 '*'만으로 필수를 알리는 화면이 있다. 묶음을 쓰고 있을 때, 곧 같은 묶음의 다른 글 칸에 값이 있을 때만
  // 필수로 본다(2026-11-15 그리팅 다우데이타: 시험명을 넣은 어학 묶음의 '외국어 *'를 선택 항목으로 보고 묻지 않아 필수 칸이 빈 채 남음).
  // 비어 있는 묶음(프로젝트·봉사활동)의 '*' 칸은 지금처럼 필수가 아니다.
  let cardRequired=false;
  if(/\*\s*$/.test(name)&&type!=='file'&&!['radio','checkbox','hidden'].includes(type)&&!['radio','checkbox','option'].includes(role)&&
    (['input','textarea','select'].includes(tag)||role==='combobox')){
    for(let block=element.parentElement?.closest('[role="group"],fieldset'),level=0;block&&level<6;block=block.parentElement?.closest('[role="group"],fieldset'),level++){
      // 묶음은 칸이 셋 이상 든 가장 가까운 묶음이다. 단추형 선택 칸만 있는 묶음('외국어활용능력')도 묶음으로 세어 화면 전체로 넘어가지 않게 한다.
      const controls=[...block.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([type="file"]),textarea,select,[role="combobox"]')];
      if(controls.length<3)continue;
      // 글 칸의 값만 본다. 단추형 선택 칸은 고르지 않았을 때도 안내 글자가 보여 값이 있는지 가릴 수 없다.
      // 검색형 선택 칸(input role=combobox)도 뺀다. 고르지 않아도 기본 표시값('주전공')이 값으로 들어 있어, 쓰지 않는 대학원 묶음을
      // 쓰는 묶음으로 보고 학교명·졸업구분을 필수로 물었다(2026-11-16 그리팅 인스파이어).
      cardRequired=controls.some(control=>control!==element&&['INPUT','TEXTAREA'].includes(control.tagName)&&
        control.getAttribute('role')!=='combobox'&&!control.readOnly&&!!control.value);
      break;
    }
  }
  const descriptions = named('aria-describedby') || fileSurface?.description || '';
  const limits = [];
  if (element.hasAttribute('maxlength')) limits.push({unit:'UTF16',max:Number(element.getAttribute('maxlength')),basis:'native'});
  const displayed = [...(name+' '+descriptions).matchAll(/(?:최대|maximum|max)\s*[:：]?\s*([\d,]+)\s*(bytes?|바이트|characters?|자|words?|단어)/gi)];
  for (const match of displayed) limits.push({unit:/byte|바이트/i.test(match[2])?'UTF8_BYTE':/word|단어/i.test(match[2])?'UNSUPPORTED_WORD':'UTF16',max:Number(match[1].replaceAll(',','')),basis:'displayed'});
  const state = type === 'file' ? [...element.files].map(file=>({name:file.name,sizeBytes:file.size,mimeType:file.type})) :
    tag === 'select' ? {value:element.value,index:element.selectedIndex,labels:[...element.selectedOptions].map(option=>option.label)} :
    ['checkbox','radio'].includes(type) ? !!element.checked :
    ['checkbox','radio'].includes(role) ? element.getAttribute('aria-checked')==='true'?true:element.getAttribute('aria-checked')==='false'?false:null :
    role==='combobox'&&element.hasAttribute('aria-valuetext')?element.getAttribute('aria-valuetext'):
    // 단추형 선택 칸은 고른 뒤 value에 사이트 내부 코드(MALE 등)를, 글자로 고른 선택지를 보여 준다. 값이 있을 때만 보이는 글자를 상태로 읽는다
    // (2026-11-14 그리팅 성별: '남성'을 고른 뒤 상태를 'MALE'로 읽어 선택 불일치로 멈춤). 값이 비어 있으면 '선택' 같은 자리 표시 글자다.
    role==='combobox'&&tag==='button'&&!element.isContentEditable ? (()=>{const shown=(element.innerText||element.textContent||'').replace(/\s+/g,' ').trim();
      if(element.value)return shown;
      // 값을 골라도 value가 비어 있는 단추형 선택 칸이 있다(2026-11-14 그리팅 '학교소재지': '서울'을 고른 뒤에도 value가 빈 문자열).
      // 자리 표시 상태 표식(data-placeholder-shown)이 없고 보이는 글자가 '선택' 같은 자리 표시 글자가 아니면 고른 값으로 읽는다.
      if(element.hasAttribute('data-placeholder-shown')||element.querySelector('[data-placeholder-shown]'))return '';
      // 이름표가 없어 보이는 글자가 곧 칸 이름이 된 단추도 자리 표시 표식이 없으면 고른 값이다. 사이트가 기본값을 미리 골라 둔 칸이
      // 그렇다(2026-11-14 그리팅 '주전공': 기본값이라 표식이 없고, 자리 표시인 '전공계열'에는 표식이 있다). 빈 칸으로 읽으면 같은 값을
      // 고른 뒤에도 빈 칸으로 보여 선택 불일치로 작업이 끝난다.
      return /^(?:선택|선택하세요|선택해\s*주세요|선택\s*안\s*함|select|select\.*|choose\.*|please select.*|-+)?$/i.test(shown)?'':shown;})() :
    // 날짜 조각 칸(role=spinbutton)은 비어 있을 때 '년'·'월' 같은 자리 표시 글자를 내용으로 보여 준다. 값이 있을 때만 aria-valuenow가 붙는다.
    // 자리 표시 글자를 입력된 값으로 읽으면 빈 칸을 채워진 칸으로 잘못 본다.
    role==='spinbutton'&&element.isContentEditable&&!element.hasAttribute('aria-valuenow') ? '' :
    element.isContentEditable ? element.innerText : element.value ?? '';
  return {tag,type,role,name,context:group,description:descriptions,state,genericInteraction,genericContainer,filePickerAlias,valueShortcut,
    // 달력 격자를 여는 단추(aria-haspopup=grid). 격자에서 날짜를 고르는 동작은 아직 지원하지 않는다.
    calendarTrigger:(tag==='button'||role==='button')&&element.getAttribute('aria-haspopup')==='grid',
    // 지원서 양식이 있는 화면의 머리말·바닥글 메뉴 링크(회사 소개, 채용 목록, 로그인). 누르면 지원서 밖으로 나간다.
    siteNavigationLink:tag==='a'&&element.hasAttribute('href')&&!element.getAttribute('href').startsWith('#')&&!element.closest('form')&&
      !!element.closest('header,nav,footer,[role="banner"],[role="navigation"],[role="contentinfo"]')&&
      (element.ownerDocument.querySelectorAll('form input:not([type="hidden"]),form textarea,form select').length>=3||
        // 양식이 없는 공고 화면에서도, 본문에 같은 이름의 단추·링크가 있으면 머리말 쪽은 메뉴다. 공고의 '지원하기' 대신 머리말 '지원하기'를 누르면
        // 채용 목록으로 나간다(2026-11-16 그리팅 오피앤: 목록 화면의 검색 칸 하나만 보고 사용자 대기).
        (mine=>!!mine&&[...element.ownerDocument.querySelectorAll('a,button,[role="button"]')].some(other=>other!==element&&
          !other.closest('header,nav,footer,[role="banner"],[role="navigation"],[role="contentinfo"]')&&
          text(other).replace(/\s+/g,'')===mine&&other.checkVisibility?.({visibilityProperty:true,opacityProperty:true})))(text(element).replace(/\s+/g,''))),
    href:element.getAttribute('href') ?? '',editable:element.isContentEditable,readonly:!!element.readOnly,
    disabled:element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true',
    required:!!element.required || element.getAttribute('aria-required') === 'true' || !!mirrored?.required || !!fileSurface?.required || labelRequired || groupRequired || cardRequired,choiceGroup,
    expanded:element.getAttribute('aria-expanded'),multiple:!!element.multiple,
    accept:(element.getAttribute('accept') ?? '').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean),
    limits,min:element.getAttribute('min'),max:element.getAttribute('max'),step:element.getAttribute('step'),
    pattern:element.getAttribute('pattern'),minLength:element.hasAttribute('minlength')?Number(element.getAttribute('minlength')):null,
    visible:element.checkVisibility({visibilityProperty:true,opacityProperty:true}) ||
      type === 'file' && (labels.some(label=>label.checkVisibility({visibilityProperty:true,opacityProperty:true})) || !!fileSurface),
    options:tag === 'select' ? [...element.options].map((option,index)=>({index,label:option.label,value:option.value,
      disabled:option.disabled || !!option.closest('optgroup')?.disabled})) : []};
}

function frameOrigin(frame) {
  while (['about:blank','about:srcdoc'].includes(frame.url()) && frame.parentFrame()) frame = frame.parentFrame();
  // 아직 주소가 없는 iframe은 출처를 알 수 없다. 허용 출처가 아닌 것으로 다룬다.
  try { return new URL(frame.url()).origin; } catch { return null; }
}

/** 현재 원문과 DOM handle은 PC 메모리에만 남기며 공개 관찰에는 해시를 넣는다. */
export async function captureGenericActionPage(page, context) {
  const {allowedOrigin,ownerId,jobId,siteSessionId,assertCurrent,allowLoopbackForTest=false} = context;
  genericRequire(typeof assertCurrent === 'function' && ownerId && jobId && siteSessionId, 'PC_GENERIC_CONTEXT_REQUIRED');
  genericRequire(genericOrigin(page.url(),allowLoopbackForTest) === allowedOrigin, 'PC_GENERIC_ORIGIN_CHANGED');
  await assertCurrent({ownerId,jobId,siteSessionId,pageUrl:page.url()});
  const elements=[], targets=new Map(), descriptors=[], unread=[], acquired=new Set();
  try {
    for (const frame of page.frames()) {
      if (frame !== page.mainFrame()) {
        const frameElement = await frame.frameElement();
        try { if (!await frameElement.isVisible()) continue; }
        finally { await frameElement.dispose(); }
      }
      // 구글 reCAPTCHA 영역은 지원서 입력 칸이 아니라 보안 확인 표시다. 읽지 못한 입력 영역으로 세지 않는다.
      // 보안문자 풀이는 실행기가 하지 않고 사람이 직접 한다(2026-11-13 윈스 지원서 화면의 reCAPTCHA로 PC_GENERIC_UNREAD_FRAME 중단).
      if (frame !== page.mainFrame() && /^https:\/\/(?:www\.google\.com|www\.recaptcha\.net)\/recaptcha\//.test(frame.url())) continue;
      // 차단돼 오류 문서로 남은 iframe과 지도 삽입 화면은 지원서 입력 영역이 아니다. '읽지 못한 입력 영역'으로 세지 않는다
      // (2026-11-14 그리팅 공고의 Google 지도).
      if (frame !== page.mainFrame() && (frame.url().startsWith('chrome-error://') || frame.url().startsWith('https://www.google.com/maps/embed/'))) continue;
      if (frameOrigin(frame) !== allowedOrigin) { unread.push('CROSS_ORIGIN_FRAME'); continue; }
      // 숨겨진 다른 단계는 현재 관찰 예산을 쓰지 않는다. label로 노출된 파일 입력은 따로 확인한다.
      const handles = await frame.locator(`:is(${SELECTOR}):visible,input[type="file"]`).elementHandles();
      if(context.protocol?.additionalHandles)handles.push(...await context.protocol.additionalHandles(frame,SELECTOR));
      for(const handle of handles)acquired.add(handle);
      genericRequire(handles.length <= 512, 'PC_GENERIC_OBSERVATION_TOO_LARGE');
      for (const handle of handles) {
        let retained = false;
        try {
          let rawMeta = await handle.evaluate(describeGenericElement);
          // 파일 라벨은 input의 대체 표시다. 별도 click 대신 승인된 upload 경로만 제안한다.
          if(rawMeta.filePickerAlias)continue;
          // 달력 격자 단추는 눌러도 넣을 날짜를 고를 수 없고, 누르면서 생긴 부수 요청이 막히면 작업이 끝난다
          // (2026-11-14 그리팅 생년월일 'Open calendar'). 화면 변화에는 포함하되 행동 후보로는 내놓지 않는다.
          // 이름표를 읽을 수 있는 달력 단추는 날짜 칸으로 내놓는다(2026-11-16: 생년월일·재학기간이 채워지지도 물어지지도 않음). 날짜는 달력에서 골라 넣는다.
          let calendarRaw=null;
          // '주소 찾기'로만 채우는 읽기 전용 주소 칸은 넣을 수 있는 칸으로 내놓는다. 넣을 때 검색 창에서 승인한 주소와 같은 결과를 고른다.
          if(rawMeta.tag==='input'&&rawMeta.readonly&&rawMeta.visible){
            const address=await handle.evaluate(describeAddressSearch,ADDRESS_SEARCH_PATTERN).catch(()=>null);
            if(address){calendarRaw=rawMeta;rawMeta=addressSearchMeta(rawMeta,address);}
          }
          if(rawMeta.calendarTrigger&&rawMeta.visible){
            const calendar=await handle.evaluate(describeCalendarTrigger).catch(()=>null);
            // 실행 직전 검사는 원래 읽은 메타와 대조하므로 바꾸기 전 메타를 따로 둔다.
            if(calendar){calendarRaw=rawMeta;rawMeta=calendarTriggerMeta(rawMeta,calendar);}
          }
          if(rawMeta.calendarTrigger){descriptors.push({frame:frame.url(),meta:rawMeta,nonActionable:true});continue;}
          // 년·월·일 조각 칸은 묶음의 첫 조각만 하나의 날짜 칸으로 보여 주고, 나머지 조각은 행동 후보에서 뺀다.
          let segmentRaw=null;
          if(rawMeta.role==='spinbutton'&&rawMeta.visible){
            const segments=await handle.evaluate(describeDateSegments).catch(()=>null);
            if(segments&&!segments.first){descriptors.push({frame:frame.url(),meta:rawMeta,nonActionable:true});continue;}
            if(segments){segmentRaw=rawMeta;rawMeta={...dateSegmentsMeta(rawMeta,segments),type:segments.parts.includes('day')?'date':'month'};}
          }
          const protocol = context.protocol && (rawMeta.visible || rawMeta.type==='file') ? await context.protocol.describe(handle,rawMeta) : null;
          if(protocol?.nonActionable){descriptors.push({frame:frame.url(),meta:rawMeta,nonActionable:true});continue;}
          if(protocol?.preserved){descriptors.push({frame:frame.url(),meta:rawMeta,preservedBinding:protocol.bindingSha256});continue;}
          const meta = protocol?.meta??rawMeta;
          if (!meta.visible || meta.genericContainer || meta.disabled&&!context.includeDisabled || ['hidden','password','reset'].includes(meta.type)) continue;
          // 이름 없는 아이콘은 추가·삭제·이동 중 어느 동작인지 알 수 없다.
          // 페이지 변화에는 포함하되 모델이 추측 클릭할 후보로 제공하지 않는다.
          if(meta.valueShortcut||!meta.name.trim()&&(['button','a','summary'].includes(meta.tag)||['button','link','menuitem','tab'].includes(meta.role)||meta.genericInteraction)){
            descriptors.push({frame:frame.url(),meta,nonActionable:true});continue;
          }
          // 개인정보 처리방침·약관 문서로 가는 링크는 지원서 칸이 아니다. 누르면 지원서 밖으로 나가므로 모델의 후보로 내놓지 않는다
          // (2026-11-14 그리팅: 모델이 '개인정보 처리방침' 링크를 세 번 골라 작업이 멈춤).
          if(meta.tag==='a'&&meta.href&&!meta.href.startsWith('#')&&/개인정보\s*처리\s*방침|이용\s*약관|privacy\s*policy|terms\s*(?:of|and)\s*/i.test(meta.name)){
            descriptors.push({frame:frame.url(),meta,nonActionable:true});continue;
          }
          // 지원서 양식 밖의 머리말·바닥글 메뉴 링크는 지원서 칸이 아니다. 모델이 다 채운 뒤 머리말의 'Apply' 메뉴를 제출 단추로 보고 눌러
          // 요청이 막히고 작업이 끝났다(2026-11-15 그리팅 다우데이타 113번째 판단). 양식이 없는 공고 화면의 링크는 그대로 둔다.
          if(meta.siteNavigationLink){descriptors.push({frame:frame.url(),meta,nonActionable:true});continue;}
          // 이메일·휴대폰 확인이나 인증 요청 단추는 사이트가 본인에게 확인 메일·문자를 보내는 동작이다. 승인 자료 입력이 아니고
          // 사람이 받아서 확인해야 하므로 모델의 후보로 내놓지 않는다(2026-11-14 그리팅 '이메일 확인': 눌렀다가 요청이 막혀 작업이 멈춤).
          if((meta.tag==='button'||meta.role==='button')&&meta.type!=='submit'&&
            /^(?:이메일|메일|휴대폰|휴대전화|전화번호|연락처|본인)\s*(?:확인|인증)(?:하기|\s*요청)?$|^인증\s*(?:요청|번호\s*(?:받기|전송|발송)|하기)$|^중복\s*확인$/.test(meta.name.trim())){
            descriptors.push({frame:frame.url(),meta,nonActionable:true});continue;
          }
          // 이름도 묶음 제목도 없는 선택 목록(예: 화면 아래의 언어 선택)은 어떤 승인 자료와도 맞출 수 없다.
          // 모델의 입력 후보로 내놓지 않는다. 이름 없는 글 입력칸은 문항 확인에서 쓰므로 그대로 둔다.
          if(!meta.name.trim()&&!meta.context.trim()&&!meta.required&&meta.tag==='select'){
            descriptors.push({frame:frame.url(),meta,nonActionable:true});continue;
          }
          const addRow=(meta,rawForCheck,handle)=>{
          genericRequire(elements.length < 256 && meta.options.length <= 256, 'PC_GENERIC_OBSERVATION_TOO_LARGE');
          const ref='e'+elements.length, stateSha256=genericDigest(meta.state);
          const row={ref,tag:meta.tag,role:meta.role,name:meta.name.slice(0,1000),context:meta.context.slice(0,500),
            type:meta.type,required:meta.required,readonly:meta.readonly,expanded:meta.expanded,
            multiple:meta.multiple,disabled:meta.disabled,min:meta.min,max:meta.max,step:meta.step,
            pattern:meta.pattern,minLength:meta.minLength,
            valuePresent:meta.state===null?null:Array.isArray(meta.state)?meta.state.length>0:typeof meta.state==='object'?meta.state.value!=='':meta.state!=='' && meta.state!==false,
            stateSha256,accept:meta.accept,limits:meta.limits,
            options:meta.options.map(option=>({label:option.label,disabled:option.disabled})),
            selected:meta.tag==='select'?meta.state.labels:[],
            checked:['checkbox','radio'].includes(meta.type)||['checkbox','radio'].includes(meta.role)?meta.state:null};
          elements.push(row); descriptors.push({frame:frame.url(),meta});
          targets.set(ref,{handle,frame,frameUrl:frame.url(),meta,rawMeta:rawForCheck,element:row,
            ...(protocol?.binding?{protocolBinding:protocol.binding}: {})}); retained=true;
          };
          addRow(meta,segmentRaw??calendarRaw??rawMeta,handle);
          // 기간을 단추 하나로 받는 칸은 종료일 칸을 하나 더 내놓는다(시작일 칸은 위에서 내놓았다). 칸의 신원이 섞이지 않게
          // 단추만 감싼 바로 위 요소를 종료일 칸으로 쓴다. 그런 요소가 없으면 종료일 칸은 내놓지 않는다.
          if(meta.calendarRange&&calendarRaw){
            const wrapper=(await handle.evaluateHandle(element=>{const parent=element.parentElement;
              return parent&&!parent.matches('[role="group"],fieldset,form,body')&&
                parent.querySelectorAll('button,input,select,textarea,[role="button"],[role="combobox"]').length===1?parent:null;})).asElement();
            if(wrapper){
              acquired.add(wrapper);
              const wrapperRaw=await wrapper.evaluate(describeGenericElement),end=await wrapper.evaluate(describeCalendarTrigger,'end').catch(()=>null);
              if(end)addRow(calendarTriggerMeta(wrapperRaw,end),wrapperRaw,wrapper);
              else{await wrapper.dispose();acquired.delete(wrapper);}
            }
          }
        } finally { if (!retained){await handle.dispose();acquired.delete(handle);} }
      }
    }
    genericRequire(elements.length>0,'PC_GENERIC_OBSERVATION_EMPTY');
    const observation={schema_version:'web-action.observation.v1',id:randomUUID(),pageUrl:page.url(),
      pageRevision:genericDigest(descriptors),elements,unreadReasons:[...new Set(unread)]};
    return {observation,targets,context,pageUrl:page.url(),used:false,busy:false,
      async close(){this.used=true;await Promise.all([...targets.values()].map(target=>target.handle.dispose().catch(()=>{})));targets.clear();}};
  } catch(error) { await Promise.all([...acquired].map(handle=>handle.dispose().catch(()=>{}))); throw error; }
}

/** 사이트 제어의 표시 상태도 실행 전과 같은 해석기로 읽는다. 원본 DOM 검사는 별도로 유지한다. */
export async function readGenericTarget(context,target) {
  if(target.protocolBinding&&context.protocol?.read)return context.protocol.read(target);
  const raw=await target.handle.evaluate(describeGenericElement);
  // 날짜 조각 묶음은 관찰 때와 같은 형태(하나의 날짜 칸)로 읽는다.
  if(target.meta?.addressSearch){
    const address=await target.handle.evaluate(describeAddressSearch,ADDRESS_SEARCH_PATTERN);
    genericRequire(address,'PC_GENERIC_ELEMENT_CHANGED');
    return addressSearchMeta(raw,address);
  }
  if(target.meta?.calendarDate){
    const calendar=await target.handle.evaluate(describeCalendarTrigger,target.meta.calendarPart);
    genericRequire(calendar,'PC_GENERIC_ELEMENT_CHANGED');
    return calendarTriggerMeta(raw,calendar);
  }
  if(target.meta?.dateSegments){
    const segments=await target.handle.evaluate(describeDateSegments);
    genericRequire(segments?.first,'PC_GENERIC_ELEMENT_CHANGED');
    return {...dateSegmentsMeta(raw,segments),type:target.meta.type};
  }
  return raw;
}

export async function assertGenericSnapshot(page,snapshot,target) {
  const context=snapshot.context;
  await context.assertCurrent({ownerId:context.ownerId,jobId:context.jobId,siteSessionId:context.siteSessionId,
    pageUrl:snapshot.pageUrl,pageRevision:snapshot.observation.pageRevision});
  genericRequire(page.url()===snapshot.pageUrl && genericOrigin(page.url(),context.allowLoopbackForTest)===context.allowedOrigin,'PC_GENERIC_PAGE_CHANGED');
  if(target) {
    genericRequire(target.frame.url()===target.frameUrl && await target.handle.evaluate(element=>element.isConnected),'PC_GENERIC_ELEMENT_CHANGED');
    genericRequire(genericDigest(await target.handle.evaluate(describeGenericElement))===genericDigest(target.rawMeta??target.meta),'PC_GENERIC_ELEMENT_CHANGED');
  }
  const latest=await captureGenericActionPage(page,context);
  try { genericRequire(latest.observation.pageRevision===snapshot.observation.pageRevision,'PC_GENERIC_PAGE_CHANGED'); }
  finally { await latest.close(); }
}
