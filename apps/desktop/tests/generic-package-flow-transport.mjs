// 실제 패키지의 정책 판단 뒤 전송만 합성 서버로 바꾸는 시험 도구다. 제품 모듈은 변경하지 않는다.
// 모델 행동·자료 매칭·승인·실행·재조회는 패키지 코드를 사용하며 실사이트 성공의 근거가 아니다.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

export function fixtureRequestTarget(url,method,{origin,caseId,fixtureOrigin}) {
  if(origin!=='https://example.com'||fixtureOrigin!=='http://127.0.0.1:31537'||!/^wa-[a-f0-9]{16}$/.test(caseId))
    throw Error('PACKAGE_FIXTURE_CONFIGURATION_INVALID');
  const parsed=new URL(url);
  if(parsed.origin!==origin||parsed.search||parsed.hash||parsed.username||parsed.password)
    throw Error('PACKAGE_FIXTURE_REQUEST_OUT_OF_SCOPE');
  let path=parsed.pathname;
  if(path==='/jobis214/form/'+caseId)path='/form/'+caseId;
  const allowed=method==='GET'&&['/form/','/frame/','/state/'].some(prefix=>path===prefix+caseId)||
    method==='POST'&&path==='/state/'+caseId;
  if(!allowed)throw Error('PACKAGE_FIXTURE_REQUEST_OUT_OF_SCOPE');
  return fixtureOrigin+path;
}

/** Electron main에서 실제 패키지가 이미 읽은 Playwright 객체에만 시험 전송을 주입한다. */
export async function installPackageFixtureTransport({playwrightPath,undiciPath,origin,caseId,fixtureOrigin}) {
  fixtureRequestTarget(origin+'/jobis214/form/'+caseId,'GET',{origin,caseId,fixtureOrigin});
  const require=createRequire(import.meta.url),{chromium}=require(playwrightPath),{Agent,fetch}=require(undiciPath);
  const transport=new Agent(),originalLaunch=chromium.launch,events=[],browsers=new Set();
  let contexts=0,closed=false;
  const launch=async function(options){
    if(closed)throw Error('PACKAGE_FIXTURE_TRANSPORT_CLOSED');
    const browser=await originalLaunch.call(this,options);browsers.add(browser);
    browser.on('disconnected',()=>browsers.delete(browser));
    const originalContext=browser.newContext.bind(browser);
    browser.newContext=async contextOptions=>{
      const context=await originalContext(contextOptions),contextId=++contexts;
      const originalRoute=context.route.bind(context);
      context.route=async(pattern,handler,options)=>originalRoute(pattern,async(route,...args)=>{
        const proxy=new Proxy(route,{get(target,key){
          if(key==='continue')return async overrides=>{
            if(closed||overrides&&Object.keys(overrides).length)throw Error('PACKAGE_FIXTURE_TRANSPORT_OVERRIDE_FORBIDDEN');
            const request=target.request(),method=request.method(),startedAt=Date.now();
            let destination;
            try{destination=fixtureRequestTarget(request.url(),method,{origin,caseId,fixtureOrigin});}
            catch{events.push({contextId,method,at:startedAt,phase:'out_of_scope_blocked'});return target.abort();}
            const body=request.postDataBuffer(),headers={};
            const contentType=request.headers()['content-type'];if(contentType)headers['Content-Type']=contentType;
            // continue 호출은 기존 읽기 또는 단발 쓰기 정책이 허용한 뒤에만 도달한다.
            const event={contextId,method,path:new URL(destination).pathname,at:startedAt,phase:'policy_allowed_transport',
              requestBytes:body?.length??0,bodySha256:body?digest(body):null};events.push(event);
            try{
              const response=await fetch(destination,{method,body:body??undefined,headers,dispatcher:transport,
                redirect:'error',signal:AbortSignal.timeout(45000)});
              const bytes=Buffer.from(await response.arrayBuffer());
              event.status=response.status;event.durationMs=Date.now()-startedAt;event.responseBytes=bytes.length;
              return target.fulfill({status:response.status,headers:{'Content-Type':response.headers.get('content-type')??'application/octet-stream'},body:bytes});
            }catch(error){event.errorType=error.name;event.phase='fixture_transport_failed';return target.abort();}
          };
          const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
        }});
        return handler(proxy,...args);
      },options);
      return context;
    };
    return browser;
  };
  chromium.launch=launch;
  return {
    summary:()=>({schema:'packaged-policy-fixture-transport.v1',transportInjected:true,productPolicyModified:false,
      publicDnsGuardReplaced:false,realEmployerVerified:false,contexts,events:[...events]}),
    async close(){closed=true;if(chromium.launch===launch)chromium.launch=originalLaunch;
      for(const browser of browsers)await browser.close().catch(()=>{});await transport.close();},
  };
}
