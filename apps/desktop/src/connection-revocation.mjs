/** 중앙 기기 자격이 폐기되면 기기 연결과 사이트 로그인 상태를 한 번에 제거한다. */
export async function clearRevokedConnection(error, forget) {
  if (!error || error.status !== 401) return false;
  await forget();
  return true;
}
