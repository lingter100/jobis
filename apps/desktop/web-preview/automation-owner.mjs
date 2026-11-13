/** 서버 장애를 로그아웃으로 해석하면 미저장 지원서를 닫게 된다. 명시 인증 거절만 구분한다. */
export async function automationOwner(response){
  if(response.status===401||response.status===403)return null;
  if(!response.ok)throw Error('PC_APP_SESSION_UNAVAILABLE');
  const member=await response.json();
  if(!Number.isSafeInteger(member?.id)||member.id<=0||typeof member.role!=='string')throw Error('PC_APP_SESSION_UNAVAILABLE');
  return member.role==='USER'&&!member.passwordChangeRequired?String(member.id):null;
}
