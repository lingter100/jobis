const BASE='http://127.0.0.1:18471', HOST='talent.hyundai.com';
let current=null;
async function request(session,path,data){
 const r=await fetch(BASE+path,{method:'POST',headers:{'Content-Type':'application/json','X-Jobis-Pair':session.key},body:JSON.stringify(data)});
 if(!r.ok)throw Error('연결 코드 또는 실행기를 확인해 주세요.');return r.json();
}
async function stop(session=current){
 if(!session)return;
 if(session.cleanup)return session.cleanup;
 session.stopping=true;
 session.cleanup=(async()=>{
  await session.ready.catch(()=>{});
  // 탭을 먼저 닫는다. 닫기 실패 시 쓰기 차단 규칙을 제거하지 않는다.
  if(session.tabId!==null){
   const exists=await chrome.tabs.get(session.tabId).catch(()=>null);
   if(exists)await chrome.tabs.remove(session.tabId);
  }
  await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:[214,215]});
  if(current===session)current=null;
 })();return session.cleanup;
}
function observe(){
 const visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
 const nodes=Array.from(document.querySelectorAll('a,button,textarea,input,select')).filter(visible);
 const elements=nodes.map((e,id)=>({id,tag:e.tagName.toLowerCase(),type:e.type||null,
  label:(e.innerText||e.getAttribute('aria-label')||e.placeholder||'').trim().slice(0,800),
  href:e.tagName==='A'?e.href:null,required:e.hasAttribute('required'),maxLength:e.getAttribute('maxlength')}));
 const root=document.querySelector('main,#contents,#content,.contents')||document.body;
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);const parts=[];
 while(walker.nextNode()){
  const n=walker.currentNode,e=n.parentElement;
  if(!e||e.closest('script,style,textarea,input,header,nav,footer')||!visible(e))continue;
  const t=n.textContent.trim();if(t)parts.push(t);
 }
 const text=parts.join('\n').replace(/[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/g,'[EMAIL]').replace(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/g,'[PHONE]');
 const nonce=crypto.randomUUID();window.__jobisQuestion214={nodes,nonce,url:location.href};
 return {url:location.href,title:document.title,text:text.slice(0,24000),truncated:text.length>24000,elements,nonce};
}
async function snapshot(session){
 const tabId=session.tabId;
 const tab=await chrome.tabs.get(tabId);if(new URL(tab.url).hostname!==HOST)throw Error('SITE_NOT_ALLOWED');
 return (await chrome.scripting.executeScript({target:{tabId},func:observe}))[0].result;
}
async function execute(session,command){
 if(session.stopping)throw Error('CONNECTION_STOPPED');
 if(!Number.isFinite(command.deadline)||Date.now()>=command.deadline*1000)throw Error('COMMAND_EXPIRED');
 const tabId=session.tabId;
 if(command.action==='observe')return snapshot(session);
 if(command.action==='navigate'){
  const u=new URL(command.url);if(u.protocol!=='https:'||u.hostname!==HOST||u.port||u.username||u.password||!/^(\/apply\/|\/main\/)/.test(u.pathname))throw Error('TARGET_NOT_ALLOWED');
  await chrome.tabs.update(tabId,{url:u.href,active:false});await new Promise(r=>setTimeout(r,2000));return snapshot(session);
 }
 if(command.action==='click'){
  await chrome.scripting.executeScript({target:{tabId},func:({elementId,nonce})=>{
   const state=window.__jobisQuestion214;
   if(!state||state.nonce!==nonce||state.url!==location.href)throw Error('STALE_OBSERVATION');
   const e=state.nodes[elementId];if(!e?.isConnected||!['A','BUTTON'].includes(e.tagName)||e.type==='submit')throw Error('ELEMENT_NOT_ACTIONABLE');
   if(/제출|저장|동의|삭제|탈퇴|로그아웃|지원\s*완료|submit|save|consent|delete|sign\s*out/i.test((e.innerText||'')+' '+(e.getAttribute('aria-label')||'')))throw Error('WRITE_ACTION_BLOCKED');
   if(e.tagName==='A'&&e.target&&e.target!=='_self')throw Error('POPUP_NOT_ALLOWED');
   if(e.tagName==='A'&&e.href&&!e.href.startsWith('javascript:')){const u=new URL(e.href);if(u.protocol!=='https:'||u.hostname!=='talent.hyundai.com'||u.username||u.password||u.port)throw Error('SITE_NOT_ALLOWED');}
   document.addEventListener('submit',ev=>ev.preventDefault(),{capture:true,once:true});e.click();
  },args:[command]});
  await new Promise(r=>setTimeout(r,1500));return snapshot(session);
 }
 throw Error('ACTION_NOT_ALLOWED');
}
async function loop(session){
 try{
  while(current===session&&!session.stopping&&Date.now()<session.deadline){
   const {command}=await request(session,'/poll',{});
   if(session.stopping)break;
   if(command){let result;try{result={ok:true,observation:await execute(session,command)}}catch(e){result={ok:false,error:String(e.message).slice(0,300)}}if(!session.stopping)await request(session,'/result',{id:command.id,...result});}
   else await new Promise(r=>setTimeout(r,1000));
  }
 }catch(e){console.warn('Jobis 조회 연결 종료:',e.message)}finally{await stop(session)}
}
async function connect(key){
 if(current)return {message:'이미 연결 중이거나 종료 중이에요.'};
 const session={key,tabId:null,stopping:false,cleanup:null,deadline:Date.now()+30*60*1000};current=session;
 session.ready=(async()=>{
  await request(session,'/connect',{});
  if(session.stopping)throw Error('CONNECTION_STOPPED');
  const tab=await chrome.tabs.create({url:'about:blank',active:false});session.tabId=tab.id;
  // 첫 사이트 요청 전 차단한다. 읽기용 POST도 차단되면 미관찰로 보고한다.
  await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:[214,215],addRules:[
   {id:214,priority:1,action:{type:'block'},condition:{tabIds:[tab.id],requestMethods:['post','put','patch','delete'],resourceTypes:['main_frame','sub_frame','stylesheet','script','image','font','object','xmlhttprequest','ping','csp_report','media','websocket','other']}},
   {id:215,priority:1,action:{type:'block'},condition:{tabIds:[tab.id],resourceTypes:['websocket']}}
  ]});
  if(session.stopping)throw Error('CONNECTION_STOPPED');
  await chrome.tabs.update(tab.id,{url:'https://talent.hyundai.com/apply/applyList.hc',active:false});
 })();
 try{await session.ready;if(!session.stopping)void loop(session);}
 catch(e){await stop(session);throw e;}
 return {message:session.stopping?'연결을 종료했어요.':'별도 배경 탭에 연결했어요. 지원서는 저장하지 않습니다.'};
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id)return;
 (async()=>{
  if(message.action==='stop'){await stop();return {message:'연결을 종료했어요.'}}
  if(message.action!=='start')return {message:'알 수 없는 요청이에요.'};
  return connect(message.key);
 })().then(reply).catch(e=>reply({message:e.message}));return true;
});
