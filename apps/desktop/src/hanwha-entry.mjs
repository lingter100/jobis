const origin='https://www.hanwhain.com';
const api='https://hwadm.hanwhain.com';

function sourceOf(request,expected){
  if(expected!==origin||request.method()!=='POST'||request.isNavigationRequest()||request.redirectedFrom?.()||
    !['xhr','fetch'].includes(request.resourceType()))return null;
  const frame=request.frame(),target=new URL(request.url()),source=new URL(frame.url());
  if(frame!==frame.page().mainFrame()||source.origin!==origin||target.origin!==api||target.username||target.password||target.search||target.hash)return null;
  return {source,target};
}

/** 2026-11-17 공식 화면에서 확인한 공개 문구·공고 조회만 허용한다. 지원서 생성·저장은 포함하지 않는다. */
export function hanwhaReadRequest(request,expected){
  try{
    const context=sourceOf(request,expected);if(!context)return false;
    const {source,target}=context;
    if(!['/portal/apply/recruit/detail','/portal/login/login','/login/oauthCallback','/portal/login/oauthCallback'].includes(source.pathname))return false;
    const existing=/^\/new-backend\/portal\/api\/rmResume\/agreement-exists\/([1-9][0-9]{0,9})\/[1-9][0-9]{0,18}$/.exec(target.pathname);
    if(!existing&&!['/new-backend/portal/api/locale','/new-backend/portal/api/locale/lang-list','/new-backend/portal/api/rcRecruit/get-rcrt'].includes(target.pathname))return false;
    const raw=request.postData();if(typeof raw!=='string'||raw.length>300)return false;
    const body=JSON.parse(raw),keys=Object.keys(body??{}).sort().join(',');
    if(target.pathname==='/new-backend/portal/api/locale')
      return keys==='locale,system'&&body.system==='portal'&&body.locale==='ko';
    if(target.pathname==='/new-backend/portal/api/locale/lang-list')
      return keys==='ccLangCd,cgCdList'&&body.ccLangCd==='ko'&&JSON.stringify(body.cgCdList)==='["I18N_LANG"]';
    const id=source.searchParams.get('rtSeq');
    if(existing)return source.pathname==='/portal/apply/recruit/detail'&&existing[1]===id&&keys==='';
    return source.pathname==='/portal/apply/recruit/detail'&&target.pathname==='/new-backend/portal/api/rcRecruit/get-rcrt'&&
      keys==='hidnKey,langCd,rtSeq'&&/^[1-9][0-9]{0,9}$/.test(id??'')&&body.rtSeq===Number(id)&&body.hidnKey===null&&body.langCd==='ko';
  }catch{return false;}
}

/** 수동 창에서 사용자가 연 동일 공고의 작성 화면만 새 읽기 연결로 확인한다. */
export function hanwhaProbeUrl(applicationUrl,currentUrl){
  try{
    const source=new URL(applicationUrl),current=new URL(currentUrl),id=source.searchParams.get('rtSeq');
    if(source.origin===origin&&source.pathname==='/portal/apply/recruit/detail'&&/^[1-9][0-9]{0,9}$/.test(id??'')&&
      current.origin===origin&&!current.search&&!current.hash&&
      new RegExp('^/portal/apply/recruit/apply/'+id+'/[1-9][0-9]{0,18}$').test(current.pathname))return current.href;
  }catch{}
  return applicationUrl;
}

/** 수동 인증 창의 정확한 로그인 요청만 추가한다. 비밀번호 등 인증 본문에는 접근하지 않는다. */
export function hanwhaLoginRequest(request,expected){
  try{
    const context=sourceOf(request,expected);
    return !!context&&context.source.pathname==='/portal/login/login'&&context.target.pathname==='/new-backend/portal/api/login';
  }catch{return false;}
}

/** 공식 로그인 대기열을 정상 통과하도록 수동 창에서만 SDK의 통신을 허용한다. 대기열 응답을 대체하지 않는다. */
export function hanwhaQueueRequest(request,expected){
  try{
    if(expected!==origin||request.method()!=='POST'||request.isNavigationRequest()||request.redirectedFrom?.()||
      !['xhr','fetch'].includes(request.resourceType()))return false;
    const frame=request.frame(),source=new URL(frame.url()),target=new URL(request.url());
    return frame===frame.page().mainFrame()&&source.origin===origin&&
      ['/portal/login/login','/login/oauthCallback','/portal/login/oauthCallback'].includes(source.pathname)&&
      target.origin==='https://waiting.hanwhain.com'&&!target.username&&!target.password&&!target.search&&!target.hash&&
      /^\/vwr\/(?:preqenter|preqalive|get|enter|alive|cancel|complete)$/.test(target.pathname);
  }catch{return false;}
}

/** 공고 본문에서 공식 지원 버튼으로 진입한다. 네트워크 쓰기 정책은 그대로 적용한다. */
export async function enterHanwhaApplication(page,signal){
  signal.throwIfAborted();
  const initial=new URL(page.url());
  if(initial.origin!==origin||initial.pathname!=='/portal/apply/recruit/detail'||!/^[1-9][0-9]{0,9}$/.test(initial.searchParams.get('rtSeq')??''))return;
  const button=page.getByRole('button',{name:'지원하기',exact:true});
  await button.waitFor({state:'visible',timeout:15000});signal.throwIfAborted();
  if(page.url()!==initial.href)throw Error('PC_INPUT_PREVIOUS_PAGE_CHANGED');
  if(await button.count()!==1||await button.isDisabled())throw Error('PC_INPUT_FORM_NOT_READY');
  await button.click();signal.throwIfAborted();
}
