# 2026-11-17 공고 SQLite·공개 자료 운영 반영 요약

- 관련: S15P31B103-441, EXP-0199, 운영 MR !372, 도구·기록 MR !373
- 승인: 사용자가 후속 질문에 "MySQL과 공고·분석 SQLite 모두 반영"으로 답변
- 실행: 21:49:31~21:51:46 KST, 종료 코드 0, journal complete, 타이머 복구 오류 0
- 개발 SHA: `6c17b756b3a54ab8e7ef807add120a04ef4bc97a`
- 운영 SHA: `778067e8daeb1c80d3448b26ae80dace7779f293`
- 도구 커밋: `f19c5c67`, 실행 전 계획 커밋: `4ddee2d8`

```text
writers-paused
backups-and-restores-verified: source_tables=17 postings=38175 analysis=8263
sqlite-and-public-files-equal
complete: postings=38175 analysis=8263
finished: status=complete
```

기존 운영 16표·공고 17,635건에서 개발 스냅샷 17표·공고 38,175건·분석 8,263건으로 반영했다. DB 전체 SQL/BLOB과 이미지 캐시 2,387개·기업 로고 6,834개·추천 facts 사본·링크 revision 파일의 해시가 공개 전에 일치했다. 원본/기존 운영 각각 백업·독립 복원 시험을 통과했고, 재개 뒤 백업 2개·복원 사본 1개를 재계산해 manifest 일치를 재확인했다.

| 집계 | SHA-256 |
| --- | --- |
| 개발/반영 SQLite 논리 SQL | `5e31df0b630339eefefbe1423581f8415d85f755146ab4c482d845b72ddd1a0d` |
| 기존 운영 SQLite 논리 SQL | `16e84e8b59d273e7aaff86b7f07a304fea48396381be57208b0fdb186cf52f04` |
| 개발 전체 DB·공개 파일 manifest | `aa57bcb9355ab62e303337333a65792d33b6c4fb436bfed379fb52e68972153e` |
| 공개 목록 전체 공고/직무/행 ID | `5942b4e1da243dceb7d47fe3ed7cdff73a83b02088cc4145be876b9c801098b1` |

- 공개 목록 양 환경 각각 15,497묶음, ID 집합 일치. SQLite 원본 행 수와 묶음 수를 구분한다.
- 저장 분석 공고 3묶음의 stored_local 전체 응답 일치, status=ok·label 존재. 분석 품질/게시 승인을 의미하지 않는다.
- 이미지 캐시 3개·로고 3개를 양 환경에서 조회해 12회 HTTP 200·스냅샷 파일 해시 일치. 모델 추론·원본 이미지 재다운로드 요청 없음.
- release 2개·health 6개·CSRF 2개 HTTP 200. 애플리케이션 7개·개발 DB 1개 총 8컨테이너 healthy, 수집 타이머 2개 active.
- 두 환경 모델 파일/내부 링크 동일성 확인. 개발 수집 소유·잠금·실행 디렉터리는 운영으로 복제하지 않음.
- MySQL·개인 첨부 승격 complete 유지. 서비스 코드와 배포 SHA는 유지했다.

합성 시험은 초기 Path/문자열 처리 오류를 수정한 뒤 6건 모두 통과했다. 실제 운영 장애를 주입하지 않았으며 실패 복구 분기는 합성 시험, 실제 데이터 복원은 격리 경로에서 검증했다. 성공한 일회성 systemd 실행 단위는 종료하고 로그·백업·복원 사본·교체 전 파일은 서버 보호 경로에 보관했다. 추가 상시 동기화 정책이나 자동 배포 연결은 변경하지 않았다.
