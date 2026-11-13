import { randomUUID } from 'node:crypto';

// 원문·URL·쿠키를 읽지 않고 쓰기 요청의 시작/종료 개수만 추적한다.
// 이는 대기 신호이며 전송 권한이나 저장 성공의 증거가 아니다.
function install({key,origin}){
  if(globalThis.origin!==origin||Object.hasOwn(globalThis,key))return;
  let pending=0;const methods=new WeakMap(),write=method=>!['GET','HEAD','OPTIONS'].includes(String(method??'GET').toUpperCase());
  const begin=()=>{pending++;let ended=false;return()=>{if(!ended){ended=true;pending--;}};};
  const originalFetch=globalThis.fetch;
  globalThis.fetch=function(input,init){
    if(!write(init?.method??input?.method))return Reflect.apply(originalFetch,this,arguments);
    const end=begin();try{return Promise.resolve(Reflect.apply(originalFetch,this,arguments)).finally(end);}catch(error){end();throw error;}
  };
  const originalOpen=XMLHttpRequest.prototype.open,originalSend=XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open=function(method){methods.set(this,method);return Reflect.apply(originalOpen,this,arguments);};
  XMLHttpRequest.prototype.send=function(){
    if(!write(methods.get(this)))return Reflect.apply(originalSend,this,arguments);
    const end=begin();this.addEventListener('loadend',end,{once:true});
    try{return Reflect.apply(originalSend,this,arguments);}catch(error){end();throw error;}
  };
  Object.defineProperty(globalThis,key,{value:Object.freeze({pending:()=>pending}),configurable:false});
}

/**
 * 실행 환경이 없는 프레임(차단된 외부 지도·광고처럼 오류 문서로 남은 iframe, 아직 주소가 없는 iframe)의 evaluate는 끝나지 않는다.
 * 그런 프레임 하나 때문에 작업 전체가 멈추지 않도록 프레임마다 기다리는 시간을 제한한다
 * (2026-11-14 그리팅 공고: 차단된 Google 지도 iframe 때문에 첫 관찰 전에 만료까지 멈춤).
 */
const within=(promise,ms,fallback)=>{let timer;
  return Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve(fallback),ms);})]).finally(()=>clearTimeout(timer));};
const usable=frame=>{const url=frame.url();return !!url&&!url.startsWith('chrome-error://');};

export async function genericNetworkProgress(context,page,origin){
  const key='__jobis_network_'+randomUUID().replaceAll('-','');
  await context.addInitScript(install,{key,origin});
  for(const frame of page.frames())if(usable(frame))await within(frame.evaluate(install,{key,origin}).catch(()=>{}),2000);
  return {async pending(){
    let count=0;
    for(const frame of page.frames()){
      if(!usable(frame))continue;
      try{count+=await within(frame.evaluate(key=>globalThis[key]?.pending()??0,key),2000,0);}catch{/* 이동 중인 문서는 네트워크 경계가 따로 추적한다. */}
    }
    return count;
  }};
}
