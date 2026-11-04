# TS-0053: Flyway 마이그레이션 번호 변경·충돌로 인한 로컬 체크섬 불일치

- **상태:** 해결 (로컬 DB 재생성·번호 조정, MySQL 회귀 PASS)
- **날짜:** 2026-11-04 (첫 발생 2026-11-03)
- **영역:** api
- **관련:** 에픽 S15P31B103-228(커뮤니티 고도화) 작업 브랜치, 팀원 커밋 `9a94da68`·`03e171ce`(번호 조정), develop `ee9769fa`(V20 추가)

## 증상

2026-11-03 커뮤니티 화면 확인을 위해 로컬에서 API를 시작하자 Tomcat 시작 단계에서 애플리케이션이 종료됐다. 최상위 오류는 `sessionAuthenticationFilter` → `memberRepository` 빈 생성 실패로 보였지만, 원인 예외는 Flyway 검증 실패였다.

```text
FlywayValidateException: Validate failed: Migrations have failed validation
Migration checksum mismatch for migration version 14
-> Applied to database : -1309127100
-> Resolved locally    : -2029518401
Migration checksum mismatch for migration version 15
-> Applied to database : 542379241
-> Resolved locally    : -1694135410
Migration checksum mismatch for migration version 16
-> Applied to database : 188162427
-> Resolved locally    : 542379241
Migration checksum mismatch for migration version 17
-> Applied to database : -1168940422
-> Resolved locally    : 188162427
```

2026-11-04에는 작업 브랜치에 최신 develop을 병합하자 같은 번호의 마이그레이션 파일이 두 개가 됐다.

```text
V20__create_signup_email_verification.sql      (develop, 2026-11-02)
V20__add_community_post_author_deleted_at.sql  (작업 브랜치, 2026-11-03)
```

## 환경

- API: Spring Boot 4.1.1, Flyway 12.4.0, Java 21 (Windows 로컬 실행)
- DB: 로컬 Docker MySQL 8.0 (`infra/local/docker-compose.yml`, 볼륨 `mysql-data`)
- 테스트는 H2 + `ddl-auto: create-drop`·Flyway 비활성이라 이 문제를 잡지 못한다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 이번 커뮤니티 변경(FE 파일만)이 빈 생성 오류를 일으켰다 | 변경 파일 확인: FE만 수정, 마이그레이션·엔티티 변경 없음 | 틀림 |
| 2 | 빈 생성 오류(`memberRepository`)가 원인이다 | 스택의 마지막 `Caused by` 확인 | 틀림. 결과일 뿐이고 `flywayInitializer` 검증 실패가 원인 |
| 3 | 이미 적용된 마이그레이션 파일 내용이 바뀌었다 | DB 체크섬과 로컬 체크섬 비교: DB의 V15 = 로컬 V16, DB의 V16 = 로컬 V17 | 맞음. 내용이 아니라 **번호가 한 칸씩 밀림** |
| 4 | develop에서 번호를 바꾼 커밋이 있다 | `git log --name-status -- db/migration` | 맞음. `9a94da68`(계정 보안 V13→V14), `03e171ce`(관리자·공지·FAQ·문의 V14~V17→V15~V18) |
| 5 | (11-04) 작업 브랜치의 새 마이그레이션이 develop의 새 마이그레이션과 같은 번호다 | `git diff --name-only HEAD...origin/develop -- db/migration` | 맞음. 둘 다 V20 |

## 근본 원인

Flyway는 버전 번호로 마이그레이션을 식별하고 적용한 파일의 체크섬을 `flyway_schema_history`에 남긴다. 여러 브랜치가 각자 "develop 마지막 번호 + 1"로 파일을 만든 뒤 병합 과정에서 **번호를 바꾸면**, 옛 번호로 이미 적용한 로컬 DB는 같은 번호에 다른 파일이 오므로 체크섬 불일치로 시작하지 못한다. 반대로 번호를 조정하지 않으면 같은 번호의 파일이 두 개가 되어 Flyway가 실행되지 않는다.

`flyway repair`로 체크섬만 맞추면 안 된다. 로컬 DB에는 새 V14(계정 보안) 테이블이 실제로 없으므로 기록만 맞추면 이후 실행 중 다른 오류가 난다.

## 해결

- 2026-11-03: 로컬 DB를 새로 만들어 V1~V19를 다시 적용했다 (`docker compose --env-file .env -f infra/local/docker-compose.yml down -v` → `up -d`).
- 2026-11-04: 작업 브랜치의 마이그레이션을 develop 다음 번호로 바꿨다 (`V20__add_community_post_author_deleted_at.sql` → `V21`, 새 주제 마이그레이션은 `V22`). SRS 버전 번호(v0.15 충돌)도 함께 조정하고 로컬 DB를 다시 만들었다.
- DDL 회귀 검증기 기대값을 실제 값으로 갱신했다(develop 병합 77 테이블·110 FK, 주제 추가 후 78·112). MySQL 8.0.46 네이티브 회귀 PASS: `docs/database/tests/results/20261104-mysql-8.0.46-develop-merge.json`, `20261104-mysql-8.0.46-topic.json`.

## 재발 방지

- 새 마이그레이션을 만들기 전과 **MR 직전에** 최신 develop을 받아 `db/migration`의 마지막 번호를 확인한다. 겹치면 아직 공유되지 않은 내 파일의 번호만 올린다.
- 이미 develop에 들어간 마이그레이션은 번호·내용을 바꾸지 않는다. 바꿔야 하면 새 번호 파일을 추가한다.
- develop을 병합한 뒤 `db/migration` 번호가 바뀌었으면 로컬 DB를 다시 만든다. 체크섬 오류가 나면 `repair`가 아니라 재생성으로 해결한다.
- 서버 시작 실패 로그는 마지막 `Caused by`부터 읽는다.

## 배운 점

증상(인증 필터 빈 생성 실패)과 원인(마이그레이션 번호 변경)이 서로 다른 계층에 있었다. 체크섬 값이 한 칸씩 어긋난 패턴이 "파일 내용 변경"이 아니라 "번호 이동"이라는 단서였다. H2 기반 테스트는 Flyway를 쓰지 않아 이 종류의 문제를 잡지 못하므로, 마이그레이션 변경은 실제 MySQL(로컬 실행 또는 회귀 검증기)에서 확인해야 한다.
