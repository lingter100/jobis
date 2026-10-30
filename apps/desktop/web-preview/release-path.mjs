// 앱에 포함한 정적 화면 대신 서버에서 받아야 하는 공개 배포 파일만 허용한다.
export function isReleasePath(path) {
  return (
    path === "/downloads/web-preview/latest.json" ||
    path === "/downloads/Jobis-Web-Preview-x64.exe" ||
    /^\/downloads\/web-preview\/Jobis-Web-Preview-[0-9A-Za-z.+-]+-[0-9a-f]{8}-x64\.exe$/.test(
      path,
    )
  );
}
