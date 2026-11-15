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

## 개발 반영

- MR !308은 20:46 develop에 병합됐다. 병합 SHA는 `def966d0f8b25c4366aeb3f992a82bbd827dd09e`이며 squash 없이 영역별 커밋을 유지했다.
- 개발 배포 build264가 같은 SHA를 사용했다. 20:54 공개 release SHA 일치, 웹·API·AI health200, 미인증 me401을 확인했다. 공개 sources11개 모두 note=null로 이전 진단 노출이 사라졌다.
- build264 전체 결과는 SUCCESS(877.271초)다. 배포 뒤 서비스 검사와 Windows 앱 관련43개 검사가 통과했고 0.1.0-preview.377을 게시했다. 21:02 웹·API·AI health200, 미인증 me401, sources11개 note=null 및 웹·Windows 앱 SHA 일치를 다시 확인했다. 실제 채용 사이트 입력·제출, GPU 추론, master 병합·운영 배포는 수행하지 않았다.
- 사전검증 전용 job은 두 SUCCESS 결과를 보존한 채 비활성화했다.
- S15P31B103-390~395에 영역별 수정·검증·커밋·MR·배포 근거를 추가하고 모두 완료 상태로 전환했다. 이 문서는 완료한 보안 코드의 배포 결과이며 이후 기록 전용 커밋의 SHA와 구분한다.
