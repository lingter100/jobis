/**
 * 윈스(MRS) URL 항목의 종류 선택(2026-11-14).
 * 주소 칸과 종류 단추는 한 세트다. 종류 단추는 이름·문맥이 없어 모델이 고르지 못하고, 종류가 비면 사이트가 다음 단계로 넘기지 않는다.
 * 승인한 주소의 호스트가 잘 알려진 서비스면 그 종류를 고르고, 아니면 추측하지 않고 다람쥐 말풍선으로 사용자에게 묻는다.
 */
export const MRS_LINK_KINDS=['홈페이지','블로그','유튜브','링크드인','인스타그램','노션','티스토리','브런치','깃허브','페이스북','트위터','틱톡','기타'];
const HOSTS=[
  [/(^|\.)github\.(com|io)$/,'깃허브'],[/(^|\.)linkedin\.com$/,'링크드인'],[/(^|\.)(youtube\.com|youtu\.be)$/,'유튜브'],
  [/(^|\.)instagram\.com$/,'인스타그램'],[/(^|\.)notion\.(so|site)$/,'노션'],[/(^|\.)tistory\.com$/,'티스토리'],
  [/(^|\.)brunch\.co\.kr$/,'브런치'],[/(^|\.)(facebook|fb)\.com$/,'페이스북'],[/(^|\.)(twitter|x)\.com$/,'트위터'],
  [/(^|\.)tiktok\.com$/,'틱톡'],[/(^|\.)(blog\.naver\.com|velog\.io|medium\.com)$/,'블로그'],
];
const ADDRESS='input[name^="etcGroupResumeItemAnswers.socialMediaAnswerList."][name$=".address"]';

/** 주소의 호스트가 잘 알려진 서비스일 때만 종류 이름을 돌려준다. 그 밖에는 null(추측하지 않는다). */
export function mrsKnownLinkKind(url){
  try{
    const parsed=new URL(String(url).trim());if(!/^https?:$/.test(parsed.protocol))return null;
    const host=parsed.hostname.toLowerCase();return HOSTS.find(([pattern])=>pattern.test(host))?.[1]??null;
  }catch{return null;}
}

/** 브라우저 안에서 실행: 주소 칸을 하나만 품은 가장 가까운 줄에서, 주소 칸 앞에 놓인 단추 하나를 종류 단추로 본다. */
function linkKindOpener(input){
  const visible=node=>node.checkVisibility?.({visibilityProperty:true,opacityProperty:true});
  for(let row=input.parentElement,depth=0;row&&depth<7;row=row.parentElement,depth++){
    if([...row.querySelectorAll('input,textarea')].filter(visible).length!==1)return null;
    const before=[...row.querySelectorAll('button')].filter(button=>visible(button)&&!button.disabled&&
      button.compareDocumentPosition(input)&Node.DOCUMENT_POSITION_FOLLOWING);
    if(before.length===1)return before[0];
    if(before.length>1)return null;
  }
  return null;
}

/** 이 단추가 URL 항목의 종류 단추인지. 모델의 행동 후보에서 빼는 데 쓴다. */
export const isMrsLinkKindOpener=new Function('button','selector',`
  const linkKindOpener=${linkKindOpener.toString()};
  return [...button.ownerDocument.querySelectorAll(selector)].some(input=>linkKindOpener(input)===button);`);
export const MRS_LINK_ADDRESS_SELECTOR=ADDRESS;

/**
 * 주소가 들어 있는데 종류를 고르지 않은 URL 줄. 주소 값은 PC 안에서만 쓴다.
 * 돌려주는 값: [{index,url}].
 */
export async function pendingMrsLinkKinds(page){
  return page.evaluate(new Function('arg',`
    const linkKindOpener=${linkKindOpener.toString()};
    const text=node=>(node.innerText||node.textContent||'').replace(/\\s+/g,' ').trim();
    return [...document.querySelectorAll(arg.selector)].map(input=>{
      const index=Number(input.name.split('.').at(-2)),opener=linkKindOpener(input);
      return opener&&input.value.trim()&&Number.isSafeInteger(index)&&!arg.kinds.includes(text(opener))?{index,url:input.value.trim()}:null;
    }).filter(Boolean).slice(0,20);`),{selector:ADDRESS,kinds:MRS_LINK_KINDS}).catch(()=>[]);
}

/**
 * index번째 URL 줄의 종류 단추를 열어 kind를 고른다. 고른 뒤 단추 글자가 kind로 바뀐 것을 확인한다.
 * 돌려주는 값: 골랐으면 true. 화면 구조가 다르거나 선택지가 없으면 아무것도 바꾸지 않고 false(오류를 던지지 않는다).
 */
export async function chooseMrsLinkKind(page,index,kind){
  if(!MRS_LINK_KINDS.includes(kind)||!Number.isSafeInteger(index)||index<0)return false;
  const clear=()=>page.evaluate(()=>{for(const old of document.querySelectorAll('[data-jobis-link-kind]'))old.removeAttribute('data-jobis-link-kind');}).catch(()=>{});
  const input=page.locator(`input[name="etcGroupResumeItemAnswers.socialMediaAnswerList.${index}.address"]`);
  try{
    if(await input.count()!==1)return false;
    const url=await input.inputValue();
    const found=await input.evaluate(new Function('input',`
      const linkKindOpener=${linkKindOpener.toString()};const opener=linkKindOpener(input);
      if(!opener)return false;opener.setAttribute('data-jobis-link-kind','opener');return true;`));
    if(!found)return false;
    const opener=page.locator('[data-jobis-link-kind="opener"]').first();
    const mark=()=>page.evaluate(({kinds,kind})=>{
      for(const old of document.querySelectorAll('[data-jobis-link-kind="option"]'))old.removeAttribute('data-jobis-link-kind');
      const text=node=>(node.innerText||node.textContent||'').replace(/\s+/g,' ').trim();
      const options=[...document.querySelectorAll('button,[role="option"],li')].filter(node=>node.getAttribute('data-jobis-link-kind')!=='opener'&&
        kinds.includes(text(node))&&node.checkVisibility?.({visibilityProperty:true,opacityProperty:true}));
      const innermost=options.filter(node=>!options.some(other=>other!==node&&node.contains(other)));
      if(new Set(innermost.map(text)).size<3)return false;
      const chosen=innermost.filter(node=>text(node)===kind);
      if(chosen.length!==1)return false;
      chosen[0].setAttribute('data-jobis-link-kind','option');return true;
    },{kinds:MRS_LINK_KINDS,kind}).catch(()=>false);
    let ready=await mark();
    if(!ready){
      await opener.click({timeout:5000});
      for(const until=Date.now()+2500;!(ready=await mark())&&Date.now()<until;)await page.waitForTimeout(150);
    }
    if(!ready){await page.keyboard.press('Escape').catch(()=>{});return false;}
    await page.locator('[data-jobis-link-kind="option"]').first().click({timeout:5000});
    await page.waitForTimeout(300);
    // 종류를 고르면서 주소가 지워지는 화면이면 원래 주소를 다시 넣는다.
    if(url&&await input.inputValue().catch(()=>url)!==url)await input.fill(url,{timeout:5000}).catch(()=>{});
    const shown=await opener.evaluate(node=>(node.innerText||node.textContent||'').replace(/\s+/g,' ').trim()).catch(()=>'');
    return shown===kind;
  }catch{await page.keyboard.press('Escape').catch(()=>{});return false;}
  finally{await clear();}
}
