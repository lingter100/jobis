const providers=new Set(['https://www.google.com','https://recaptcha.google.com']);
const challenge=url=>providers.has(url.origin)&&url.pathname.startsWith('/recaptcha/');

/** 로그인 전용 창에서 보안 확인을 실제로 로드한다. 자동 해결·토큰 대체·상위 창 이동은 하지 않는다. */
export function inputCaptchaRequestAllowed(request,origin){
 try{
  const url=new URL(request.url());
  if(url.protocol!=='https:'||url.username||url.password||(url.port&&url.port!=='443')||!challenge(url)||
    !['GET','HEAD','OPTIONS','POST'].includes(request.method())||request.redirectedFrom?.())return false;
  const frame=request.frame();if(!frame)return false;
  let root=frame,depth=0;
  while(root.parentFrame()){if(++depth>5)return false;root=root.parentFrame();}
  const top=new URL(root.url());
  if(top.origin!==origin||!/(?:^|\/)(?:login|log-in|signin|sign-in|auth|authentication)(?:[/._-]|$)/i.test(top.pathname))return false;
  if(request.isNavigationRequest())return frame!==root&&request.method()==='GET';
  if(!['fetch','xhr','script','image','stylesheet','other'].includes(request.resourceType()))return false;
  const source=new URL(frame.url());
  if(frame!==root&&!challenge(source))return false;
  return request.method()!=='POST'||(request.postDataBuffer()?.length??0)<=262144;
 }catch{return false;}
}
