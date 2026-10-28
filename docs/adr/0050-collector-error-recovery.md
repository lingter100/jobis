# ADR-0050: 수집 오류 분류와 제한 재검증

- **상태:** 제안 (161번 오류 보완은 사용자 요청, 아래 운영 방식은 구현 선택)
- **날짜:** 2026-10-26
- **결정자:** 김태민 작업 에이전트

## 배경

138번 첫 개발 수집에서 source_health 오류 4건과 원문 empty 2/error 1건이 남았다.
fss는 robots 조회 실패 후 curl 실행 파일 부재, 3개 그룹 출처는 robots 정책 차단이다.
careerlink/applyin은 감시 대상이 없지만 기존 수집기는 0건 성공을 반환한다.
원문 Page crashed 시각에는 Chromium 메모리 제한 종료 로그가 있었고, 단일 작업자 재검증으로 해당 1건이 회복됐다.
API와 정기 수집은 같은 DB에 서로 다른 시간대의 naive 문자열을 기록했다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| 모든 오류 무제한 자동 재시도/병렬 수 확대 | 일시 장애가 회복될 수 있음 | 제한 출처 재접근, 메모리 압박, 반복 empty 및 원인 소실 |
| 수집 파서 재작성·차단 우회 | 형식 변경 대응 가능 | 홍준 작업과 중복, 사이트 정책·정확성 위험 |
| 환경 보완과 명시한 실패 행의 제한 재검증 | 기존 파서·역할 보존, 원인별 후속 가능 | 파서/대상 설정 문제는 담당 인계 필요 |

## 결정

세 번째 방식을 적용한다.

1. 기존 HTTP fallback이 요구하는 curl을 AI runtime 이미지에 설치하고 빌드 때 실행 가능 여부를 검사한다. 통신 상대의 접속 허용까지 보장하지 않는다.
2. 운영 진입점은 source_health를 observed / zero_results / dependency_missing / transport_error / policy_blocked / collector_error로 분류한다. careerlink/applyin은 실제 watch_targets가 0이면 unconfigured다. 원문·URL·예외 전문을 상태 JSON에 넣지 않는다.
3. 차단·미설정은 정상 공급으로 승격하지 않는다. 미설정 출처가 요청 범위에 있으면 전체 결과를 degraded로 유지한다. inspect는 읽기 전용 관찰이며 종료 0을 전체 수집 성공으로 해석하지 않는다.
4. retry-details는 명시한 error/empty 행 1~10개만 한 번씩 처리한다. 요청 전체를 검증한 뒤 동일 운영 잠금을 얻은 상태에서 실패 사본을 먼저 저장한다. ok·blocked·없는 행은 거부한다. 자동 무한 재시도는 추가하지 않는다.
5. 기존 HTTP 추출과 details._browser_fill을 순차 호출하며 브라우저 작업자는 1개, capture=False, 전체 5분이다. 내부 함수 의존성은 생산자 인터페이스 변경 시 재검증이 필요한 경계다. 모델/GPU·중앙 저장·공유 DB 쓰기는 없다.
6. 재시도 보고서는 별도 retries 경로에 보존하고 전체 수집 status/last_success_at을 갱신하지 않는다. 이전 상태·오류·HTML 사본은 비공개 개발 볼륨에만 두고 자동 삭제하지 않는다. 보존 기간/권한 확대는 후속 정책 합의다.
7. 정기 원문 처리도 workers=1로 낮춰 같은 2GiB 제한 내 브라우저 동시 사용을 줄인다. 600건/15분 예산은 유지하며 미완료는 degraded로 표시한다. 전체 처리량 영향은 다음 예약 실행에서 측정한다.
8. AI API 컨테이너의 TZ를 정기 수집과 같은 Asia/Seoul로 지정한다. 기존 혼재 시각을 일괄 변환하지 않는다. 관찰 시각/실행 보고서는 계속 offset이 있는 UTC다.

## 결과와 한계

[EXP-0017](../records/experiments/0017-collector-detail-retry.md)에서 3건 중 1건 회복, 2건 empty 반복을 확인했다.
[TS-0007](../records/troubleshooting/0007-collector-runtime-errors.md)에 환경 오류와 잔여 원인을 구분했다.
차단 3개 출처는 허용된 대체 공급 또는 지원 제외 판단, empty 2건은 파서 담당 확인,
감시 대상 0건인 플랫폼은 대상 인계가 필요하다. 다음 전체 실행의 속도·메모리·원문 잔여 건수와 과거 시각 정정 범위는 별도 후속이다.
