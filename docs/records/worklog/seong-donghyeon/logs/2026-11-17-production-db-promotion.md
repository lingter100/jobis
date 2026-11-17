# 2026-11-17 운영 병합·MySQL·첨부 승격 요약

- 관련: S15P31B103-441, 운영 MR !372, TS-0125, 기존 TS-0117·EXP-0189
- 실행 기준: 사용자 요청의 develop→master 병합과 개발 DB 전체 운영 반영
- 개발 SHA: `6c17b756b3a54ab8e7ef807add120a04ef4bc97a`
- 운영 SHA: `778067e8daeb1c80d3448b26ae80dace7779f293`
- 동일 Git tree: `c8ce75246312671e761e268346f4666e5dcd39e2`
- 실제 완료: 2026-11-17 20:58:40 KST

## 병합·CI

| 항목 | 결과 |
| --- | --- |
| 개발 검증 | Jenkins develop #311 및 후속 #15 SUCCESS, GitLab pipeline 304998 success |
| 운영 MR | !372, 20:44:59 KST, squash 없는 merge commit |
| 첫 운영 CI | master #15 FAILURE, 277052ms. 검사·이미지 빌드 통과 후 첨부 보호 검사에서 DB 변경 전 중단, journal not_applied |
| 명시 승격 | 기존 promote_database_with_files.py를 운영 대상 커밋의 소스에서 SSH·sudo로 실행, journal complete |
| 운영 재실행 | master #16 SUCCESS, 143130ms. 실제 배포 단계에서 동일 SHA의 DB 교체 생략 확인 |

첫 실행의 실제 오류:

```text
DB 반영 중단: 이력 첨부가 있어 DB 단독 환경 복제를 중단합니다. 파일·키 동반 복제 절차가 필요합니다.
```

재실행의 실제 배포 로그:

```text
동일 커밋 DB 반영 완료: 데이터 교체를 생략합니다.
Finished: SUCCESS
```

모의 회귀 시험에 같은 문구가 나올 수 있어 위 재실행 근거는 실제 Backup and deploy 단계 이후 로그에서 확인했다.

## DB·첨부

| 검증 | 실제 결과 |
| --- | --- |
| 교체 직전 운영 | 80개 테이블, 79,763행 |
| 개발 스냅샷 / 반영 후 운영 | 각각 80개 테이블, 81,075행 |
| SQL 사전 백업 | 개발 원본과 기존 운영 모두 보관, 원본 무결성 해시 일치 |
| SQL 격리 복원 | 두 백업을 각각 임시 MySQL에 복원하고 정규화 전체 SQL 해시 일치 |
| SQL 추가 검증 | source, 격리 복원, 원본 사전, 운영 적용 직후, 운영 API 시작 후, 개발 원본 최종 dump 6개의 정규화 해시 일치 |
| 첨부 | 파일 23개, DB 참조 23건. 환경별 키를 유지하면서 운영 키로 재암호화, 원문 검증 일치 |
| 기존 첨부·설정 복구 사본 | SQL과 짝인 첨부 백업 및 별도 보호된 환경 설정 복구 사본 보관 |
| 완료 모드 | database-and-career-files / complete |

정규화 전체 SQL SHA-256:

`c41326f4d857422ba650c9ebe32802cca2f493c9bcb62718eff758690252d17f`

첨부 원문 목록 집계 SHA-256:

`e9b06d4a18ac619e395bc388f9a8da90d7251f97d63e36d759fe15dcc60e75c4`

백업·원본·복구용 환경 파일은 서버 보호 경로에만 남겼다. 원문, 개별 파일 키, 접속 주소, 계정, 비밀 값은 이 요약에 포함하지 않는다. 실제 실패를 유발하는 복구 시험은 이번 운영에서 수행하지 않았으며 기존 구현의 회귀 시험과 실제 백업 복원 시험을 구분한다.

## 서비스와 범위

- 공개 개발·운영 release 2개, web/API/AI health 6개, CSRF 2개 모두 HTTP 200.
- 운영 release는 병합 SHA와 일치, 컨테이너 8개 healthy, 원래 수집 타이머 2개 active.
- 상시 동기화가 아닌 쓰기 정지 시점의 MySQL 전체 스냅샷 반영이다. 재개 뒤 새로운 사용자 쓰기는 서로 달라질 수 있다.
- 당시 별도 AI 공고·분석 SQLite는 MySQL 승격에 포함되지 않아 사용자 답변을 기다렸다. 이후 사용자가 두 DB 모두 반영하도록 명시 승인해 21:51:46 KST SQLite·공개 자료 반영도 완료했다. 공고 38,175건·분석 8,263건과 공개 API 검증은 [후속 실행 기록](2026-11-17-collector-sqlite-promotion.md), EXP-0199를 따른다.
