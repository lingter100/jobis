# TS-0045 표 조회 경로 누락으로 저장 원문 미표시

- 날짜: 2026-10-30
- 영역: web·ai
- 상태: 해결 (로컬)
- Jira: S15P31B103-297 후속 사용자 요청, MR !143

## 증상
상세 API에 저장 HTML이 있어도 상세요강이 표시되지 않았다. `group:kt-94960`은 본문 1,498자, contentStatus=ok, formatUrl=/api/v1/posting-formats/351을 함께 반환했다.

## 가설과 확인
- 원문이 수집되지 않았다: 위 응답에 실제 본문과 stored 상태가 있으므로 이 표본에서는 원인이 아니었다.
- 새 표 API 전달 경로가 빠졌다: 같은 /api/v1/posting-formats/351은 개발 API 200·ready·result 있음, 로컬 미리보기는 HTTP Error 404: Not Found였다.
- 표 조회 실패가 기존 원문도 숨겼다: PositionContent가 formatUrl이 있으면 본문·이미지 분기 전에 표 컴포넌트로 반환했고, 표 실패에는 원문 대체가 없었다.

## 해결
공개 미리보기에서 숫자 ID의 표 조회 GET 경로만 허용했다(818aa5c). 임의 하위 경로·문자 ID·인증 경로는 계속 거부한다. 표 로딩·pending·error·unavailable이고 결과가 없을 때 저장 HTML·이미지를 표시한다(f84c691). 준비된 표는 기존 우선순위를 유지한다. 저장 원문 자체가 없는 공고는 오류 안내를 유지한다.

## 검증
- 실제 로컬 표 API 404→200·ready·result 있음 확인.
- Chrome에서 KT estate 상세요강의 실제 원문 이미지 표시 확인. 표본 확인이며 모든 공고의 원문 확보 완료를 주장하지 않는다.
- Python 관련 66개·Ruff 통과. 기존 Starlette/httpx 경고 1개.
- Node 회귀 15개: 표 loading/pending/error/unavailable의 원문 대체, 준비된 결과 우선, 원문 없는 오류 안내 및 기존 상세 자동 갱신 시험.
- 관련 ESLint·타입 검사·Next.js 16.4.2 정적 46페이지 빌드 통과.

## 재발 방지
새 공개 API를 상세 화면에 연결할 때 실제 소비 경로의 로컬 프록시 허용 시험도 함께 수행한다. 보조 분석 조회 실패가 저장 원문을 숨기지 않는 회귀를 유지한다. 운영 DB·회원 자료·지원 동작·분석 생산자를 변경하지 않았다.
