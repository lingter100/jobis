/**
 * '주소 찾기'로만 받는 주소 칸(2026-11-16 그리팅 현주소).
 * 우편번호·주소 칸이 읽기 전용이고, 옆의 '주소 찾기' 단추가 화면 안의 검색 창을 연다. 검색 결과를 누르면 사이트가 두 칸을 함께 채운다.
 * 주소 칸을 넣을 수 있는 칸으로 내놓고, 넣을 때 검색 창에서 승인한 주소로 검색해 그 주소와 같은 결과 하나를 누른다.
 * 같은 결과가 없거나 둘 이상이면 아무것도 누르지 않고 닫는다. 비슷한 주소를 대신 고르지 않는다.
 */

const SEARCH_BUTTON='(?:주소|우편\\s*번호)\\s*(?:찾기|검색|조회)';

/** 시·도 이름의 줄임 표기를 정식 표기로 맞추고 띄어쓰기를 지운다(검색 결과는 정식 표기로 나온다). 그 밖의 글자는 바꾸지 않는다. */
export function genericAddressKey(text){
  const full={서울:'서울특별시',부산:'부산광역시',대구:'대구광역시',인천:'인천광역시',광주:'광주광역시',대전:'대전광역시',울산:'울산광역시',세종:'세종특별자치시',
    경기:'경기도',강원:'강원특별자치도',강원도:'강원특별자치도',충북:'충청북도',충남:'충청남도',전북:'전북특별자치도',전라북도:'전북특별자치도',전남:'전라남도',
    경북:'경상북도',경남:'경상남도',제주:'제주특별자치도',제주도:'제주특별자치도'};
  const words=String(text??'').normalize('NFC').replace(/\s+/g,' ').trim().split(' ');
  if(words.length&&full[words[0]])words[0]=full[words[0]];
  return words.join('');
}

/** 브라우저 안에서 실행: 이 칸이 '주소 찾기' 단추로만 채우는 주소 칸인가. 우편번호·상세주소 칸은 아니다. */
export function describeAddressSearch(element,pattern){
  if(element.tagName!=='INPUT'||!element.readOnly||element.disabled)return null;
  const norm=value=>String(value??'').replace(/\s+/g,' ').trim();
  const hint=norm(element.getAttribute('placeholder')||element.getAttribute('aria-label')||[...(element.labels??[])].map(label=>label.textContent).join(' '));
  if(!/주소|address/i.test(hint)||/상세|우편|detail|zip|post/i.test(hint))return null;
  for(let box=element.parentElement?.closest('[role="group"],fieldset'),depth=0;box&&depth<3;box=box.parentElement?.closest('[role="group"],fieldset'),depth++){
    const button=[...box.querySelectorAll('button,[role="button"]')].find(node=>new RegExp(pattern,'i').test(norm(node.innerText||node.getAttribute('aria-label'))));
    if(button)return {value:element.value};
  }
  return null;
}
export const ADDRESS_SEARCH_PATTERN=SEARCH_BUTTON;

/** 관찰 메타를 넣을 수 있는 주소 칸으로 바꾼다. */
export function addressSearchMeta(rawMeta,described){
  return described?{...rawMeta,readonly:false,state:described.value,addressSearch:true}:null;
}

/** 브라우저 안에서 실행: 이 주소 칸 옆의 '주소 찾기' 단추를 누른다. */
function openSearch(element,pattern){
  const norm=value=>String(value??'').replace(/\s+/g,' ').trim();
  for(let box=element.parentElement?.closest('[role="group"],fieldset'),depth=0;box&&depth<3;box=box.parentElement?.closest('[role="group"],fieldset'),depth++){
    const button=[...box.querySelectorAll('button,[role="button"]')].find(node=>new RegExp(pattern,'i').test(norm(node.innerText||node.getAttribute('aria-label'))));
    if(button){button.click();return true;}
  }
  return false;
}

/** 브라우저 안에서 실행: 열린 검색 창의 결과 줄(주소와 우편번호)을 읽거나, 지시한 줄을 누른다. */
function searchPanel(element,order){
  const visible=node=>node.checkVisibility?.()!==false&&node.getClientRects().length>0;
  const norm=value=>String(value??'').replace(/\s+/g,' ').trim();
  const dialog=[...element.ownerDocument.querySelectorAll('[role="dialog"]')].filter(root=>visible(root)&&root.querySelector('input[type="search"],input[type="text"],input:not([type])')).at(-1);
  if(!dialog)return null;
  const own=node=>norm([...node.childNodes].filter(child=>child.nodeType===3).map(child=>child.textContent).join(' '));
  // 결과 줄: 자기 글자가 다섯 자리 우편번호인 칸의 부모. 같은 줄에서 자기 글자가 가장 긴 다른 칸이 주소다.
  const rows=[...dialog.querySelectorAll('*')].filter(node=>visible(node)&&/^\d{5}$/.test(own(node))).map(zipNode=>{
    const row=zipNode.parentElement;
    const address=[...row.querySelectorAll('*')].filter(node=>node!==zipNode&&!zipNode.contains(node)).map(own).filter(text=>text&&!/^\d+$/.test(text)).sort((a,b)=>b.length-a.length)[0]??'';
    return {row,zip:own(zipNode),address};
  });
  if(!order)return {open:true,results:rows.map(item=>({zip:item.zip,address:item.address}))};
  if(order.close){const button=[...dialog.querySelectorAll('button,[role="button"]')].find(node=>/close|닫기/i.test(node.getAttribute('aria-label')||norm(node.innerText)));if(button)button.click();return !!button;}
  if(order.pick!==undefined){const target=rows[order.pick]?.row;if(!target)return false;target.click();return true;}
  return false;
}

/**
 * '주소 찾기' 검색 창에서 승인한 주소와 같은 결과 하나를 눌러 넣는다. 주소 칸에 그 주소가 보일 때만 끝내고, 보이는 값을 돌려준다.
 * 같은 결과가 하나로 정해지지 않으면 창을 닫고 실패한다.
 */
export async function pickAddressFromSearch(page,handle,text){
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  const wanted=genericAddressKey(text);
  if(wanted.length<6)fail('WEB_ACTION_MATERIAL_UNCERTAIN');
  // Escape로 닫히지 않는 창은 닫기 단추를 누른다.
  const close=async()=>{await page.keyboard.press('Escape').catch(()=>{});await page.waitForTimeout(200);
    if((await handle.evaluate(searchPanel,null).catch(()=>null))?.open)await handle.evaluate(searchPanel,{close:true}).catch(()=>{});
    await page.waitForTimeout(200);};
  if(!await handle.evaluate(openSearch,SEARCH_BUTTON))fail('PC_GENERIC_ELEMENT_CHANGED');
  let panel=null;
  for(let count=0;count<15&&!(panel=await handle.evaluate(searchPanel,null))?.open;count++)await page.waitForTimeout(200);
  if(!panel?.open)fail('PC_GENERIC_ELEMENT_CHANGED');
  // 시험 전용 진단: 검색 중 다른 출처로 나간 요청의 결과(상태·실패 문구)만 모은다.
  const net=[];const debug=process.env.JOBIS_DEBUG_PAGE==='1';
  const note=(kind,request,extra)=>{try{const url=new URL(request.url());if(url.origin!==new URL(page.url()).origin)net.push(kind+' '+request.method()+' '+url.host+url.pathname.slice(0,40)+' '+extra);}catch{}};
  const onFailed=request=>note('failed',request,request.failure()?.errorText??''),onResponse=response=>note('response',response.request(),String(response.status()));
  const onRequest=request=>note('request',request,request.resourceType());
  if(debug){page.on('requestfailed',onFailed);page.on('response',onResponse);page.on('request',onRequest);}
  try{
    // 검색 창의 입력 칸에 사람이 치듯 넣고 Enter로 검색한다. 창이 열리면 입력 칸에 커서가 가 있지 않을 수 있어 직접 누른다.
    const query=page.locator('[role="dialog"]').last().locator('input[type="search"],input[type="text"],input:not([type])').first();
    await query.click({timeout:5000});await query.fill('');
    await query.pressSequentially(String(text).replace(/\s+/g,' ').trim(),{delay:30});
    await page.waitForTimeout(600);await query.press('Enter');
    let matches=[];
    // 검색 스크립트가 늦게 내려오는 환경이 있어 결과가 나올 때까지 길게(약 30초) 기다린다. 결과가 나오면 목록이 자리 잡을 시간만 더 둔다.
    let firstSeen=-1;
    for(let count=0;count<100;count++){
      await page.waitForTimeout(300);
      panel=await handle.evaluate(searchPanel,null);
      if(!panel?.open)fail('PC_GENERIC_ELEMENT_CHANGED');
      matches=panel.results.map((item,index)=>({...item,index})).filter(item=>genericAddressKey(item.address)===wanted);
      if(panel.results.length&&firstSeen<0)firstSeen=count;
      if(firstSeen>=0&&count-firstSeen>=3)break;
      // 검색 창이 처음 열릴 때는 검색에 쓰는 스크립트가 아직 준비되지 않아 Enter가 먹지 않을 수 있다. 결과가 없으면 3초마다 다시 누른다.
      if(!panel.results.length&&count>0&&count%10===0)await query.press('Enter');
    }
    // 시험 전용 진단(JOBIS_DEBUG_PAGE=1): 결과 수와 길이만 남긴다(주소 글자는 남기지 않는다).
    if(process.env.JOBIS_DEBUG_PAGE==='1')(globalThis.__jobisAddressDebug??=[]).push({net:[...new Set(net)].slice(0,16),results:panel.results.length,matches:matches.length,wantedLength:wanted.length,
      resultLengths:panel.results.slice(0,5).map(item=>item.address.length),queryLength:String(text).length,at:Date.now()});
    if(matches.length!==1)fail('WEB_ACTION_MATERIAL_UNCERTAIN');
    if(!await handle.evaluate(searchPanel,{pick:matches[0].index}))fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
  }catch(error){await close();throw error;}
  finally{if(debug){page.off('requestfailed',onFailed);page.off('response',onResponse);page.off('request',onRequest);}}
  await page.waitForTimeout(500);
  if((await handle.evaluate(searchPanel,null).catch(()=>null))?.open)await close();
  const shown=await handle.evaluate(element=>element.value).catch(()=>'');
  if(genericAddressKey(shown)!==wanted)fail('PC_GENERIC_EXACT_INPUT_MISMATCH');
  return shown;
}
