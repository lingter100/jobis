# 프로젝트 문서

현재 개발 범위·완료 조건·구현 기준은 [요구사항 명세서(SRS)](requirements.md)을 따릅니다. 사용자가 확정한 **AI 공고 수집 → 공고 추천 → 자소서 초안 작성 → 제출자동화**의 연결 구조·화면·데이터·개발 순서는 [재설계서](jobis-workflow-redesign.md)에서 구체화합니다. 기존 필수 기능과 인수 조건을 유지하며, 재설계 문서 작성은 구현 완료 표시가 아닙니다.

## 문서 구성

| 문서 | 내용 |
| --- | --- |
| [요구사항 명세서 (SRS)](requirements.md) | 목표·범위, 사용자 유형(일반 사용자·관리자), 화면 목록, 기능·비기능 요구사항, 인수 시나리오, 결정 사항(TD·V·WD)·구현 기준 |
| [시스템 설계서](system-design.md) | 웹·API·수집·자동 지원 실행기(runner)·공용 GPU·DB 역할, 데이터 보관·통신, 자동 지원·관리자 흐름, 상태·복구, GPU 배정 전후 작업과 요구사항 연결 |
| [공고 수집부터 제출까지의 재설계](jobis-workflow-redesign.md) | AI 수집·추천·초안/첨삭·제출의 네 단계, 공고별 지원 작업·양식 버전, 계약·개발/학습 순서·인수 사례 |
| [공고 수집·분석 운영 안내](collection/operations.md) | 현재 저장소의 EC2 수집·GPU 8B 일일 분석·v4 별도 배치·저장·조회·장애 확인 |
| [한국 공고 AI 수집 상세 설계](ai-collection-design.md) | 초기 수집·모델 경계와 평가 계획. 당시 후보·가설은 현재 운영 설정과 구분 |
| [저장 분석·표 조회 계약](contracts/posting-analysis-read.md) | 로컬 성공 결과 우선 조회, 중앙 MySQL 보완, v3/v4 항목과 표·이미지 표시 |
| [공고 수집 데이터·학습·테스트 판단](ai-collection-data-evaluation.md) | 한국 원문·지원 폼 확보, 검수·누수 방지, train/dev/test 목표, 조건부 LoRA와 채택 기준, ADR-0030 |
| [AI 공개 수집 계약](contracts/ai.md) | 관찰 ID·필드 상태·근거·버전·오류, 설명용 JSON 예시. 실제 API 구현 전 제안 |
| [32B 교사·작은 모델 증류안 검토](collection/2026-10-22-teacher-student-review.md) | 최신 develop의 실제 설계·노트북 검토, 데이터/재개/잘림 문제 재현, 채택 전 보완과 기존안 비교 |
| [자율 업무 선택과 협업](team-work-allocation.md) | 고정 담당 없이 Jira에서 업무 선택, 중복·충돌 확인, 계약과 인계 |
| [AI 공고 모델과 서비스 통합 작업 계획](ai-collection-work-plan.md) | 모듈별 기술 경계, 연결 의존성, 기존 구현 이력과 후속 순서 |
| [GPU 배정 후 AI 개발 계획](ai-gpu-development-plan.md) | H200 Device0 기준 모델 후보·조건부 BF16 LoRA·기능별 순차 실험. 첫 수집 상세 기준은 ADR-0029·0030 |
| [AI 데이터 확보와 최신성·수량 판단](ai-data-acquisition-plan.md) | 로컬 실제 집계, 학습·평가·지원 폼 확보처, 부족한 자료와 검수 계획, ADR-0023 |
| [2026-10-22 공고 수집 검증](collection/2026-10-22-validation.md) | 랠릿 실수집·본문/문항 수정, 화면 검증 결과와 미검증 범위 |
| [AI 작업 방식](conventions/ai-workflow.md) | Claude 또는 Codex 단일 도구 작업, 복사용 프롬프트, 자체 리뷰·검증·커밋·MR·Jira 기록 |
| [기술 스택](tech-stack.md) | ADR-0002·0003의 구현 기준, ADR-0004의 제공 서버 구성과 실제 확인 상태 |
| [인증 구현](authentication.md) | 회원가입·로그인 방식, API·스키마·보안 설정, 실행 방법과 공개 전 보완 항목 |
| [이력 첨부자료](contracts/career-materials.md) | 자격증·증명사진·상장·포트폴리오, 서버 파일·MySQL 관리 정보, 버전·권한·휴지통·복구 계약 |
| [자소서 AI 초안·첨삭](contracts/cover-letter-ai.md) | 확인 문항·회원 경험 기반 SSAFY GMS 생성, 팀 키·근거·길이·명시 적용 계약 |
| [멤버십·테스트 결제](contracts/membership.md) | 등급별 하루 AI 한도, PLUS 이용권 토스페이먼츠 테스트 결제·환불, 관리자 부여·회수 계약(ADR-0149) |
| [CI/CD 운영 문서](cicd/README.md) | Jenkins·GitLab 연동, 개발/운영 배포, 서버 변경 내역·복구·검증 기록 |
| [데이터베이스](database/README.md) | 중앙 공개/개인/실행 DB(MySQL)의 ERD·DDL, 서버 runner 원장·저장 위치·공통 규칙 |
| [1차 발표 자료](presentations/S15P31B103_1차_발표.pptx) | 이미 완료한 발표의 당시 자료. 최신 개발 기준은 통합 요구사항 참고 |
| [프로젝트 README](../README.md) | 전체 소개, 업무 진행 방식, 저장소 링크 |
| [conventions/](conventions/) | Git 워크플로, 커밋 컨벤션, 코드 스타일 |
| [adr/](adr/README.md) | 기술 결정 기록 (Architecture Decision Record) |
| [records/](records/README.md) | 트러블슈팅(TS)·실험(EXP) 기록. 규칙은 [기록 규칙](conventions/engineering-records.md) |
| [중복 기록 번호 참조표](reference-identifiers.md) | 이미 병합된 동일 ADR·EXP·TS 번호를 제목·파일명으로 구분 |

## 현재 개발 기준

| 항목 | 상태 |
| --- | --- |
| 완성도 목표 | 팀원들이 실제로 사용할 수 있을 정도의 완성도 |
| 이용 대상 | 일반 사용자도 이용할 수 있는 서비스 |
| 필수 범위 | 공고 자동 수집·탐색·분석, 이력·경험, 자소서 작성·첨삭·관리, 자동 입력·임시 저장·승인 후 제출, 상태·자료 관리, 관리자 기능, 모델 학습·평가 |
| 사용자 유형 | 일반 사용자(구직자)·관리자 |
| 개발 순서 | AI 공고 수집 → 저장 이력·공고 추천 → 실제 문항 확인·초안/첨삭 → 제출자동화. 계약·중앙 저장·runner 기반은 병행 준비, 학습은 원문 정답 과제부터 순차 진행. 웹을 주 화면으로 유지하며 PC 연결 앱을 함께 제공 |
| 웹·앱 공통 구조 | 웹을 주 화면으로 유지하고 PC 연결 앱에서 채용 사이트를 조작. 자료·지원 상태 원본은 중앙 서버, 사이트 세션은 PC에 보호 보관. 기존 서버 실행기는 전환 검증 전 보존 |
| AI 제공 | 공고 분석·추천은 공용 GPU 모델, 자소서 초안·첨삭은 SSAFY GMS gpt-6.1-sol Responses API. GPU 모델·실행 경로·검증 이력은 [운영 안내](collection/operations.md)와 [기술 스택](tech-stack.md) 참조. 사용자 개인 키·구독 연결과 자동 대체 없음 |
| 서버·지출 | API·수집은 제공 EC2, 운영 DB는 Azure MySQL 8.0.46, 개발 DB는 사용자 승인된 EC2 내부 MySQL 8.4(ADR-0016), 모델은 공용 GPU Device0. 추가 지출 0원. 현재 호출 경로는 [운영 안내](collection/operations.md), 실제 배포·연결 검증 시점과 한계는 CI/CD·실험 기록 참조 |
| 첨삭·결제 | AI 첨삭 제공. 사람의 컨설팅과 실제 대금 결제는 제외. 멤버십 이용권은 토스페이먼츠 테스트 결제로만 제공(ADR-0149) |
| 코드 관리 | SSAFY GitLab 비공개. 오픈소스 모델 사용과 앱 코드 공개는 별개 |
| 업무 선택 | 팀원별 고정 업무·파일 소유권 없음. 각자 Jira에서 필요한 일을 선택하고 진행 중인 작업과 충돌을 조정 (ADR-0066) |
| Git·AI 협업 | 최신 develop → 작업 브랜치 → AI 자체 리뷰·검증 → push·develop MR → 개발 환경 검증 → master MR·운영 반영. 최초 전환은 Git 워크플로 참조. 팀원마다 Claude 또는 Codex 하나 선택 |
| 개별 기술 스택 | ADR-0002·0003·0004 기준. Java/Spring·Python/FastAPI·Playwright 실행기(Node/TS)·자체 이메일/비밀번호와 Google OIDC 인증. CI/CD는 ADR-0015의 Jenkins·Docker Compose. Electron은 Windows PC 연결 앱에 사용. 제공 DB는 MySQL로 진행하며(ADR-0006) 중앙 저장은 ADR-0007, 현재 웹·PC 실행은 [PC 전환 계획](local-app-transition.md), 인증은 ADR-0014·0047 적용. 실제 모델·패키지 버전은 개발자가 검증 후 고정 |
| 클론 확장 범위 | 기업 기본 정보·경력기술서·로드맵 7개 필수 채택 |
| 팀 결정 반영 | 실제 지원 팀원의 공고 1개, 승인·제공 자원만 사용·추가 지출 0원, 내부 → 소규모 IT 사용자 → 인수 기준 통과 후 일반 공개 |
| 추후 채울 정보 | 실제 시험 전 지원자·공고 URL. 외부 시험 전 운영·문의 담당·제공 기간·공개 안내. 배정 서버 정보는 안내를 받아 개발자가 확인 |
| 서비스명 | Jobis |

## 문서 범위

현재 요구사항의 실행 개정·시스템 설계·기술 스택을 우선한다. 중앙 저장은 ADR-0007을 따르고, ADR-0010·0011의 서버 실행 기준은 [PC 전환 계획](local-app-transition.md)의 ADR-0054 이후 경계로 읽는다. 이전 ADR·날짜가 붙은 실험·발표자료는 당시 이력으로 보존한다. 같은 번호의 기록은 [제목·파일명 참조표](reference-identifiers.md)로 구분한다.

구현 기본값을 정한 것과 실제 코드·시험·운영 완료는 다릅니다. GPU·사이트·설치 검증 결과는 따로 남깁니다. 발표자료와 기관 제출 산출물은 당시 기록으로 유지합니다.

- [취업 에이전트 초기 통합 설계 v0.2](agent-design.md): 친구 안과 기존 수집·검수·실제 양식 확인 흐름 통합(ADR-0031·0032).
- [공고 pilot 30건 원문 검수·8B/32B 실측](collection/2026-10-22-pilot-benchmark.md): agent 기준의 잠정 정확도, 처리 속도·GPU 메모리, 실패 기록과 ADR-0034. 학습은 미실행.
- [공고 추출 통합·검증 결과](collection/2026-10-22-teacher-integration.md): 수정 범위, CPU 회귀 37개, 미실행 범위와 후속 작업.
