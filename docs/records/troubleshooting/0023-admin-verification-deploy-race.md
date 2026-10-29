# TS-0023: 개발 API 검증 중 후속 자동 배포로 일시 502 발생

- **상태:** 완료
- **날짜:** 2026-10-29
- **영역:** infra
- **관련:** S15P31B103-227, MR !135, 실행 요약 `../worklog/seong-donghyeon/logs/2026-10-29-admin-bootstrap-env.log`

## 증상

개발 API만 기존 이미지로 재생성한 직후 Compose 종료 코드 0, API healthy, 관리자 1개·생성 감사 로그 1건을 확인했다. 그러나 뒤이은 HTTPS 검사에서 `/health/api`와 `/api/v1/auth/csrf`가 502를 반환했다. 내부 웹 프록시의 `/health/api`도 502였다.

첫 검사 오류는 `AssertionError: Development endpoint not available: /health/api`였다. 이어서 컨테이너 상태를 조회할 때 `State.Health`를 반드시 존재한다고 가정한 진단 코드에서 `KeyError: 'Health'`가 발생했다.

## 환경

Ubuntu 개발 서버, Docker Compose, Spring API와 Nginx 웹 프록시. 수동 재생성 시 배포 revision은 `cfaffed584545673bf0dad37ea7b2d77e2369f18`이었다. Python 3 표준 라이브러리로 Docker 상태·개발 DB 집계·실제 HTTPS 응답을 확인했다. 환경 파일 값·쿠키·개인 원문은 출력하지 않았다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 첫 관리자 설정이 적용되지 않았거나 생성이 실패했다 | 재생성 후 런타임 값 일치, 개발 DB 관리자·대상 관리자·생성 감사 로그 집계 확인 | 틀림. 모두 기대값과 일치하며 각 집계는 1이었다 |
| 2 | 재생성 직후 Nginx가 이전 API 주소를 잠시 사용했다 | 공개 HTTPS와 내부 프록시 응답, API 이미지·생성 시각·공유 배포 잠금 확인 | 이 현상의 주원인으로 확인되지 않음. 별도 배포가 잠금을 잡고 새로운 이미지로 컨테이너를 교체 중이었다 |
| 3 | 수동 재생성 잠금 해제 뒤 별도의 자동 배포가 시작했다 | 배포 잠금 busy, API 새 revision `15ae5a3a0a7fcfb30fe57e64b0da647dd6a45411`, 웹 created·API starting 상태 확인 | 맞음. 수동 작업과 다른 revision의 배포가 진행 중이었다 |

## 근본 원인

수동 작업은 API 재생성·DB 확인까지 공유 배포 잠금을 유지했지만 HTTPS 검사는 다음 SSH 실행으로 분리했다. 그 사이 대기하던 별도 배포가 시작되어 개발 서비스가 교체됐다. 따라서 앞서 관찰한 healthy 상태가 다음 HTTP 검사 시점의 상태를 보장하지 않았다. 생성 중 컨테이너에는 `State.Health`가 없을 수 있는데 진단 코드가 이를 고려하지 않은 점도 있었다.

## 해결

별도 배포를 변경하거나 중단하지 않고 완료를 기다렸다. 이어 `/var/lib/jobis/deploy.lock`에 배타 잠금을 잡고 현재 배포 revision 확인부터 HTTPS 로그인·로그아웃·최종 DB 집계까지 한 실행으로 수행했다. 컨테이너 상태는 `State.get('Health', {}).get('Status')`로 읽었다.

최종 확인 revision은 `15ae5a3a0a7fcfb30fe57e64b0da647dd6a45411`이며 API 이미지 label·공개 release가 일치했다. web/API/AI health와 관리자 로그인 화면은 모두 HTTP 200이었다. 관리자 로그인과 `/auth/me`는 200, 역할은 ADMIN, 첫 비밀번호 변경 요구는 true였다. 비밀번호 변경 전 관리 API는 403 `PASSWORD_CHANGE_REQUIRED`, 로그아웃은 204, 로그아웃 뒤 `/auth/me`는 401이었다. 관리자와 생성 감사 로그는 각각 1개로 유지됐다.

이번 해결은 수동 실행 순서와 검증 방법의 보완이다. 애플리케이션·배포 스크립트 코드는 변경하지 않았다. 기록은 `docs(project): TS-0023 개발 API 검증 배포 경합 기록` 커밋과 MR !135에 포함한다.

## 재발 방지

- 수동 재생성과 그 결과에 의존하는 검증은 같은 공유 배포 잠금 안에서 수행한다.
- 잠금 사용 중이면 진행 중 배포의 완료를 확인한 뒤 현재 배포 revision으로 검증한다.
- 컨테이너 생성 중에는 Health 필드가 없을 수 있으므로 진단 코드가 이를 허용한다.
- 컨테이너 healthy와 외부 HTTPS 성공을 별도로 확인하고, 최종 공개 revision·API 이미지 label을 대조한다.

## 배운 점

일시적인 502를 새 설정의 실패로 단정하기 전에 실제로 검증하는 배포 revision과 동시 배포 상태를 확인해야 한다. 서로 다른 시점의 컨테이너·HTTP 결과를 하나의 안정된 상태처럼 묶으면 안 된다.
