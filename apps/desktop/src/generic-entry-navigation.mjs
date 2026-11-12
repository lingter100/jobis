import { genericIrreversibleUrl } from './generic-action-policy.mjs';

/** 공고 소개 화면에서 지원서로 들어가는 이름. 저장·제출을 뜻하는 이름은 넣지 않는다. */
const APPLY_ENTRY=/^(?:지원\s?하기|입사\s?지원(?:하기)?|지원서\s?작성(?:하기)?|지금\s?지원하기|apply(?:\s?now)?|apply\s?for\s?this\s?job)$/i;
const EDITABLE='input:not([type=hidden]):not([type=search]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),textarea,[contenteditable=true]';

/**
 * 지원 주소가 공고 소개 화면이면 같은 사이트의 지원서 화면으로 먼저 들어간다.
 * 소개 화면은 링크가 많고 입력칸이 없어, 그대로 모델에 보내면 처리 범위를 넘거나 채울 칸을 찾지 못한다.
 * 입력칸이 이미 있거나, 들어갈 곳이 다른 출처·되돌릴 수 없는 주소이면 아무것도 하지 않는다. 값을 쓰거나 저장하지 않는다.
 */
export async function enterApplicationForm(page,allowedOrigin,{assertPublicUrl}={}) {
  try {
    if(new URL(page.url()).origin!==allowedOrigin)return false;
    if(await page.locator(EDITABLE).count()>0)return false;
    for(const role of ['link','button']) {
      const candidates=page.getByRole(role,{name:APPLY_ENTRY});
      const total=Math.min(await candidates.count(),8);
      for(let index=0;index<total;index++) {
        const target=candidates.nth(index);
        if(!await target.isVisible().catch(()=>false))continue;
        const before=page.url();
        if(role==='link') {
          const href=await target.evaluate(element=>element.href||'').catch(()=>'');
          if(!href)continue;
          const url=new URL(href);
          if(url.origin!==allowedOrigin||genericIrreversibleUrl(url))continue;
          if(assertPublicUrl)await assertPublicUrl(url.href);
          await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:20000});
        } else {
          await target.click({timeout:5000});
          await page.waitForLoadState('domcontentloaded',{timeout:20000}).catch(()=>{});
        }
        await page.waitForTimeout(1500);
        const after=new URL(page.url());
        // 다른 출처나 되돌릴 수 없는 주소로 갔으면 원래 화면으로 돌아와 기존 흐름에 맡긴다.
        if(after.origin!==allowedOrigin||genericIrreversibleUrl(after)) {
          await page.goto(before,{waitUntil:'domcontentloaded',timeout:20000}).catch(()=>{});
          return false;
        }
        if(page.url()!==before)return true;
      }
    }
  } catch {
    // 들어가지 못하면 원래 화면에서 기존 흐름대로 진행한다.
  }
  return false;
}
