const el=id=>document.getElementById(id);
const labels={starting:"준비 중",disconnected:"연결 필요",pairing:"웹에서 승인 대기",ready:"연결됨",running:"문항 확인 중",waiting_auth:"채용 사이트 로그인 필요",offline:"서버 연결 대기",storage_error:"보호 정보 확인 필요"};
async function render(){const s=await window.jobisPc.status();el("state").textContent=labels[s.state]||"상태 확인";el("message").textContent=s.message;el("code").textContent=s.connectionCode||"";
el("connect").hidden=s.state!=="disconnected";el("open").hidden=s.state!=="pairing";el("disconnect").hidden=["disconnected","starting"].includes(s.state);}
async function action(id,fn){el(id).disabled=true;el("error").textContent="";try{await fn();await render();}catch{el("error").textContent="처리하지 못했습니다. 서버 연결과 PC 상태를 확인해 주세요.";}finally{el(id).disabled=false;}}
el("connect").onclick=()=>action("connect",()=>window.jobisPc.connect());
el("open").onclick=()=>action("open",()=>window.jobisPc.open());
el("disconnect").onclick=()=>action("disconnect",()=>window.jobisPc.disconnect());
el("quit").onclick=()=>window.jobisPc.quit();
window.jobisPc.changed(()=>void render());window.jobisPc.error(text=>{el("error").textContent=text;});void render();
