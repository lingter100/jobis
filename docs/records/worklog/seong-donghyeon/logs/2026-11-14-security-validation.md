# 2026-11-14 보안 검증 실행 요약

S15P31B103-390~395, MR !308, EXP-0183, TS-0111의 실행 근거다. 비밀·접속 주소·회원 자료·원문을 포함하지 않는다. 같은 Codex의 자체 검증이며 사람의 독립 승인으로 표시하지 않는다.

| 실행 | 커밋 | 결과 |
| --- | --- | --- |
| Jenkins `jobis-security-390-validation` build1 | `6ca3af5d0391907468063dbceea32b8296b90391` | SUCCESS, 1,941.920초 |
| 같은 job build2 | `73962855e01e515d23f7158ea4a483527fa339d1` | SUCCESS, 954.355초 |

- build1: 인프라21, API941(실패·오류·skip0), AI2,505(9skip·20subtests), 실제 Chromium runner20 통과.
- build2: 최신 develop6287a0c1과 추가 수집망·팝업·OOPIF·수동 인계를 포함한다. 인프라21, API941(실패·오류·skip0), AI2,550(9skip·20subtests), runner native22 통과. 비루트 기본 runner 시험은15통과·7개 명시적 native skip이며 웹 시험 이미지와 최종 이미지 내보내기도 성공했다.
- 두 job은 개발/운영 DB 및 배포를 변경하지 않는 사전 검사다. 웹 시험 이미지, API 시험 이미지, AI 시험 이미지, runner 런타임/native 시험 이미지를 생성했다. 합성 자료와 시험 DB를 사용했다.
- Windows 최종 관련 검사: 수집망45, runner22, PC관련9, OAuth8 통과. 최신 develop 통합 루트의 PC핵심3, 타입 검사·빌드도 통과했다.
- Windows 전체 AI의 기존 Proactor 실패40개는 새 프로세스로40개 모두 통과했다. PC의 기준선 재현 실패19개와 favicon 순서의 비결정 실패1개는 관련 회귀 통과와 분리했다. 세부 조건은 EXP-0183에 있다.
- 변경19커밋 Gitleaks 탐지0. Maven/AI/Node의 공개 advisory 검사는 확인한 해석·잠금 버전에서0이다. 과거 전체 Git 이력 후보23개 중 실제 노출 자격 증명1개는 교체·이전 인증401·새 인증200을 검증했다.
- 원본 로그는 Jenkins 해당 build와 로컬 Git 제외 `.codex-build/security-review/`에 보관했다.

병합·개발 배포 및 공개 상태 확인은 실행 뒤 별도 기록으로 추가한다.
