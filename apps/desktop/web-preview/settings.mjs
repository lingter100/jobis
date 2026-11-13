// 시험 빌드는 기존 개발 환경만 사용하며 PC 연결 앱의 설정을 바꾸지 않는다.
export const WEB_ORIGIN = "https://k15b103.p.ssafy.io:28443";
// 빌드 시 고정 문자열로 치환한다. 실행 PC의 환경 변수로 버전이 바뀌지 않는다.
export const VERSION =
  typeof __JOBIS_DESKTOP_VERSION__ === "string"
    ? __JOBIS_DESKTOP_VERSION__
    : "0.1.0-preview.221";
// OAuth client ID는 공개 식별자지만 실행 PC 환경에서 바뀌지 않도록 패키징 시 고정한다.
export const GOOGLE_DESKTOP_CLIENT_ID =
  typeof __JOBIS_GOOGLE_DESKTOP_CLIENT_ID__ === "string"
    ? __JOBIS_GOOGLE_DESKTOP_CLIENT_ID__
    : "";
// 데스크톱 OAuth client는 공개 클라이언트이므로 Google이 발급한 교환 값을 패키징 시 고정한다.
export const GOOGLE_DESKTOP_CLIENT_SECRET =
  typeof __JOBIS_GOOGLE_DESKTOP_CLIENT_SECRET__ === "string"
    ? __JOBIS_GOOGLE_DESKTOP_CLIENT_SECRET__
    : "";
export const PRODUCT_NAME = "Jobis Web Preview";
