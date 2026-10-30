# EXP-0065: 기관 로고 주소 인코딩 복구 검증

- **상태:** 완료
- **날짜:** 2026-10-29
- **영역:** ai

## 목적·가설·방법 (변경 전)
사진 속 누락 기관 3곳과 기초과학연구원 총 4곳의 공식 ALIO CI 다운로드 실패를 재현했다. 한글·공백이 포함된 경로를 HTTP 요청 전에 unquote하는 것이 원인이라는 가설이다. 기준값은 4건 모두 다운로드 실패, 목록 7298건 중 logoUrl 253건이다. 동일 4개 공식 주소로 수정 후 재측정하고 실제 목록·브라우저를 확인한다. 전체 목록 증가량에는 백그라운드 작업이 섞일 수 있어 고정 4건 성공 여부를 주 지표로 삼는다.

## 기준 오류
UnicodeEncodeError 'ascii' codec can't encode characters / InvalidURL URL can't contain control characters (found at least ' ').

## 결과
고정 4개 기관은 0/4 → 4/4 다운로드·캐시 저장 성공. 해당 기관의 목록 16건 모두 logoUrl이 연결됐으며 각 기관 이미지 API는 200 image/png였다. 전체 실제 목록 logoUrl은 253 → 286건으로 증가했다(백그라운드 보완 포함, 변경 단독 기여로 해석하지 않음). 실패 캐시 추가 재시도는 24건 중 5건 저장, 19건 실패였다. 출처 미확보 기업까지 전부 해결한 것은 아니다. Chrome에서 경북대학교치과병원 실제 로고 표시를 확인했다.

확보된 기존 캐시도 정적 목록에 반영했다. 내보낸 목록은 139 → 237개이며 공개 출처 URL을 보존한다. 새 로고 자산 98개, 1665479바이트의 SHA256·이미지 유효성을 확인했다. 기존 자산 전체 검증 시 기존 PNG의 ICC 메타데이터 제한 오류 및 파일명 해시 불일치가 발견돼 기존 자산은 수정하지 않고 새 자산만 검증했다.

## 환경·재현·한계
Windows, services/ai 가상환경, .codex-build/public-preview/jobs.db와 company_logos 캐시. 고정 4개 기관의 캐시 identity로 download_declared_logo를 호출한 후 run(names=기관명, limit=4)로 저장했다. 전체 run 배치는 기관 원문 추가 조회가 오래 걸려 중단하고 이미지 캐시만 _run(limit=60, budget=40)으로 재시도했다. 정적 내보내기는 export_static이다. 기준·결과 수치는 .codex-build/logo-gap-baseline.json 및 logo-gap-result.json(커밋 제외)에 보관했다. 원격 서버·공유 DB 변경 없음.

검증은 Ruff 및 test_company_logos.py·test_posting_metadata.py 56개 통과. 기존·원문 한글 경로, 공백, %2F·%25·쿼리 보존을 검사한다. 수집 실패가 남은 이유는 여러 가지이며 이번 결과를 전체 기업 로고 확보로 보고하지 않는다. Jira 도구 미제공으로 S15P31B103-177 후속 등록 대기.
