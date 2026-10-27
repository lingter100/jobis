# TS-0010: 공고 스트림 본문 대기와 응답 제한 검증

- **상태:** 완료
- **날짜:** 2026-10-27
- **영역:** api
- **관련:** S15P31B103-149·151, ADR-0057, EXP-0028

## 증상

배포 전 Codex 자체 리뷰에서 공고 조회의 HttpRequest timeout만으로 스트림 본문 대기를 제한할 수 없음을 확인했다. 운영 장애 기록이 아니라 로컬 결함 주입 결과다. 응답 헤더와 4바이트 중 1바이트를 먼저 보낸 뒤 3초 후 나머지를 보내는 서버에 timeout 1초를 설정해도 실제 측정은 다음과 같았다.

```text
BODY_READ_SECONDS=3.15037 REQUEST_TIMEOUT_SECONDS=1 BYTES=4
```

## 환경과 원인 추적

Windows, JDK 21.0.12.1+1, java.net.http.HttpClient, 로컬 HttpServer. 임시 jshell 검사로 위 값을 확인했으며 별도 파일로 원본을 보존하지는 않았다. 재현 조건은 헤더 직후 본문 일부를 flush한 뒤 나머지를 지연시키는 것이다.

| 가설 | 확인 | 결과 |
| --- | --- | --- |
| HttpRequest.timeout이 스트림 전체 read를 제한한다 | timeout 1초, 본문 지연 3초 | 틀림. 3.15037초 뒤 본문 반환 |
| ofInputStream은 헤더 뒤 스트림을 반환해 이후 read가 별도로 대기한다 | API 흐름 확인 및 본문 중단 시험 | 맞음. synchronized 목록 갱신 잠금도 함께 오래 유지 가능 |

## 해결

해결 커밋: `fe0f989` (`feat(api): 계정별 공고 즐겨찾기 저장 구현`). 최종 통합 전체 검증은 EXP-0028에 연결한다.

공유 daemon 스케줄러가 요청 시작부터 남은 기한에 raw 스트림을 닫게 했다. gzip 초기화·본문 읽기도 이 스트림 안에서 처리하며 최대 해제 크기는 64 MiB다. 성공·실패 뒤 예약 작업을 취소하고 취소된 작업을 큐에서 제거한다. 네트워크 실패 뒤에는 5초간 빠르게 실패해 같은 잠금에서 장시간 연속 요청하지 않는다. 만료한 캐시를 정상 자료로 돌려주지 않는다.

## 재발 방지와 검증

`PostingCatalogTest.stalledResponseBodyReleasesCatalogLockAtDeadline`은 응답 시작을 확인한 뒤 서버 본문을 멈춘다. 시험 기한 200ms에서 호출이 2초 이내 실패하고 후속 호출도 잠금에 갇히지 않으며, 실패 대기기간 뒤 정상 응답으로 복구하는지 검증한다. 새 회귀를 포함한 공고 목록 검사 5건이 모두 통과했다.

```text
mvn -B -ntp -f services/api/pom.xml -Dtest=PostingCatalogTest test
Tests run: 5, Failures: 0, Errors: 0, Skipped: 0
```

로컬 결과: `.codex-build/jira149-validation/catalog-timeout-tests.log`. 이 결과는 서비스 전체의 지연·처리량 측정이 아니다. 최종 전체 검증과 MR 링크는 EXP-0028에 기록한다.
