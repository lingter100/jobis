# S15P31B103-425 develop 병합·배포 실행 요약

- 사용자 명시 요청: 현재까지 commit, push, develop merge. master/운영은 범위 제외.
- MR !349: merged, source `2ec4e4e2`, merge `3636284ff394ab521db3587297a7fd5bde78be7b`, squash 없음.
- 사전 로컬: 웹32·메뉴1·데스크톱85·정적 앱1 = 119통과0실패·skip0. 타입/번들/관련 lint/문서 링크/diff 통과.
- Jenkins develop #302: SUCCESS, 253600ms, 동일 병합 SHA 배포.
- Jenkins post-deploy #7: SUCCESS, 565818ms, 동일 병합 SHA 검증 및 앱 게시.
- DB·첨부 백업 검증 및 서비스 시험 통과. 서비스 교체 중 502 관찰 후 정상 복귀.
- 최종 환경 dev, 공개 release revision = 병합 SHA. web/api/ai health 모두200.
- GitLab 상태: `jenkinsci/branch=success`, `jobis/post-deploy=success`.
- 공개 EXE: preview.415, 310858870바이트, manifest SHA256 `d5ed1179d56a933130816ec925d049e18ee9e9e51d55b3f187740d1ea7fa9159`.
- 병합 SHA를 포함한 고정 다운로드 파일 HEAD200·길이 일치. 전체 파일 로컬 재다운로드 해시는 미검증.
- 기존 로컬 preview.431·사용자 인증 창을 재시작하거나 새 지원 요청/기업 제출을 실행하지 않음.
- 네이버 CAPTCHA는 차단 기준선만 조사, 수정·실계정 성공은 미확인. EXP-0197·TS-0124 참조.
- 후속 기록은 Markdown만 변경하며 전체 검증 기준 SHA를 유지하는 문서 생략 경로로 확인한다.
- 계정·자격·쿠키·원문 지원 자료·비공개 접속 정보는 기록하지 않음.
