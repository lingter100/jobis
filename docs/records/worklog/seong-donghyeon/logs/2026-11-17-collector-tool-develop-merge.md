# 2026-11-17 공고 DB 반영 도구 develop 병합·배포 검증

- 관련: S15P31B103-441, MR !373, EXP-0199, TS-0125
- 승인: 사용자가 MR !373을 develop에 병합하도록 명시 요청했다.
- 병합: 22:05:24 KST, squash 없이 기존 기능별 커밋 보존
- 원본 SHA: `a48ee48d819c6de854655e1c84de5ef41159daeb`
- develop 병합 SHA: `217ccc230371a1f05fb5cc6a131cd41e21da52c9`
- 병합 전 develop: `6c17b756b3a54ab8e7ef807add120a04ef4bc97a`
- 운영 master: `778067e8daeb1c80d3448b26ae80dace7779f293`

## 병합 전 확인

GitLab mergeable·충돌 없음·차단 토론 없음, 로컬 merge-tree 무충돌, 원격 SHA 일치를 확인했다. 일지 추가 직후 GitLab 상태가 잠시 checking이어서 mergeable로 계산된 뒤 정확한 source SHA를 지정해 병합했다. 원본 커밋이 develop 조상임을 확인했다.

도구와 합성 시험의 코드는 EXP-0199에서 Linux 회귀 6건 및 실제 DB 반영을 검증한 뒤 바뀌지 않았다. 현재 도구 파일의 SHA-256이 실제 실행 파일과 동일함을 확인해 해당 시험 근거를 재사용했다. 복제 도구는 명시 실행용이며 일반 배포에서 호출하지 않는다.

## 개발 배포·후속 검증

자동 실행 develop #312 / GitLab pipeline 305123이 병합 SHA로 시작했다.

| 항목 | 결과 |
| --- | --- |
| Jenkins develop #312 | SUCCESS, 243041ms, deployed:217ccc230371a1f05fb5cc6a131cd41e21da52c9 |
| 개발 DB 백업 | 실제 Backup and deploy 단계에서 완료 확인 |
| 공개 release | 개발217ccc23·운영778067e8 일치 |
| 공개 상태 | release2개·health6개·CSRF2개 HTTP200 |
| 자료 건수 | 양 환경 postings38,175·posting_analysis8,263 유지 |
| 컨테이너/타이머 | 총8개 healthy·수집타이머2개 active |
| 후속 검증 #16 | SUCCESS, 106508ms, jobis-verified:217ccc230371a1f05fb5cc6a131cd41e21da52c9 |
| PC 앱 | 입력과 공개 EXE 해시가 같아 기존 버전 유지 |

개발 컨테이너 교체 중 공개 응답502를 관찰했고 배포 후 모두200으로 정상 복귀했다. 같은 시점 운영은 기존SHA·health200을 유지했다. 모의 배포 시험에 나오는 실패/복구 문구를 실제 장애로 해석하지 않도록 실제 Backup and deploy 단계 이후 출력과 구분했다.

후속 job의 서비스 시험·정리·검증 기록까지 모두 성공했다. 이 결과 기록은 Markdown만 추가하므로 develop의 문서 전용 생략 조건을 확인해 반영한다. 최종 기록 MR/CI 링크는 원래 MR !373과 Jira441에 연결한다.

## 범위

이번 추가 병합은 공고 SQLite 복제 도구·시험·운영 절차·TS/EXP/작업 기록을 develop에 반영하는 작업이다. 앞서 완료한 운영 master 병합과 MySQL·SQLite 승격의 근거는 기존 실행 요약을 따른다. 분석 모델 추론·개별 사용자 로그인·실제 지원서 제출은 이번 검증 범위가 아니다.
