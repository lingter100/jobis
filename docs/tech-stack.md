# 기술 스택

웹 UI를 먼저 개발해 데스크톱 앱에 재사용하고 RunPod Pod에서 오픈소스 모델을 실행합니다. RunPod Pod·오픈소스 모델·PC 저장은 확정된 방향입니다. 아래 표는 그 방향을 구현할 기술 구성안이며, Electron·Tauri 중 최종 선택과 로컬 DB·추론 엔진의 세부 설정은 구현 확인 후 결정합니다.

## 실행 위치별 기술

| 위치 | 기술 | 용도 |
| --- | --- | --- |
| 공통 화면 | Next.js + React + TypeScript | 공고 탐색, 경험 입력, 자소서 편집, 지원 현황 |
| 공통 UI | Tailwind CSS + shadcn/ui | 화면과 컴포넌트 |
| 사용자 PC | Electron 또는 Tauri | 창·파일·앱 수명주기와 로컬 기능 연결 |
| 사용자 PC | SQLite + 로컬 파일 | 이력·경험·자소서 버전·첨부·지원 상태·승인 기록 |
| 사용자 PC | Playwright + Node.js/TypeScript 실행 모듈 | 지원용 브라우저의 입력·첨부·저장·승인 후 제출 |
| CPU 서버 | Java 21 + Spring Boot | 공고·계정 API, AI 요청 전달·이용량 제한 |
| CPU 서버 | Spring Security | 인증·접근 제어 |
| CPU 서버 | PostgreSQL | 공개 공고와 최소 계정·운영 정보 |
| 수집 작업 | Playwright + BeautifulSoup | 공고 수집·파싱 |
| AI 문서 분석 | PyMuPDF + 오픈소스 Vision 모델 | PDF·이미지 내용 추출 |
| GPU 서버 | Python + FastAPI | 공고·문항·양식 분석, 생성·평가 API |
| GPU 서버 | vLLM + 호환되는 오픈소스 모델 | 서비스용 모델 추론 |
| GPU 학습 | PyTorch + Transformers + PEFT + TRL | LoRA·QLoRA 학습·평가 |
| GPU 인프라 | RunPod Pod | 학습·평가·추론 실행 |
| 배포 | Docker 이미지, 데스크톱 설치 파일 | 서버 실행 환경과 앱 배포 |

모델별 추론 엔진·양자화·CUDA 호환성을 실제 환경에서 확인합니다. 여러 모델을 동시에 GPU에 올리는 것을 전제로 하지 않습니다. 임베딩·재정렬을 연결해도 개인 경험을 중앙 벡터 DB에 상시 저장하지 않습니다.

## 웹과 앱 연결

화면은 저장·파일·자동화 인터페이스를 호출합니다. Electron을 선택하면 preload와 제한된 IPC로 PC 기능을 연결합니다. Tauri를 선택하면 권한이 제한된 명령 인터페이스와 별도 자동화 실행 모듈을 연결합니다. React 화면에서 SQLite·파일 시스템·Playwright를 직접 호출하지 않습니다. 웹 개발에서는 샘플·임시 상태와 대체 구현을 사용합니다.

앱에는 빌드한 정적 화면 자원을 포함하는 구성을 기준으로 합니다. Next.js의 요청 시 서버 실행이 필요한 기능은 정적 내보내기에 포함할 수 없으므로 공통 화면과 서버 API를 분리합니다. 빌드 시 실행되는 Server Components와 요청 시 실행되는 서버 기능을 구분합니다. 설치·업데이트, 브라우저 배포, SQLite 연결은 데스크톱 개발 초기부터 확인합니다. [Next.js 정적 내보내기](https://nextjs.org/docs/app/guides/static-exports), [Tauri의 Next.js 연결](https://v2.tauri.app/start/frontend/nextjs/).

## 서버와 개발 도구

Codex·Claude는 개발 보조 도구입니다. OpenAI·Claude·GMS API를 자소서 생성·첨삭·브라우저 판단의 서비스 경로에 연결하지 않습니다.

CPU 서버와 GPU 역할을 분리하며 CPU 서버 사양은 실제 지급 환경에 맞춥니다. RunPod는 Pod 템플릿·이미지로 배포합니다. Pod 내부에 Docker Compose 환경을 다시 구성하지 않습니다.

## 이전 추천안과의 차이

기존 기술 목록은 모두 확정된 선택을 뜻하지 않습니다. LangGraph는 AI 작업 순서 관리, Redis·Celery는 서버의 비동기 공고 처리, pgvector는 공개 공고 검색 용도로 추가할 수 있습니다. 어떤 기술을 사용하더라도 개인 경험·자소서·지원 상태의 원본은 PC에 둡니다. 인증 제공자·CI/CD·모니터링·CPU 서버 배포 구성은 지급 환경과 운영 요구에 맞춰 정합니다.

Toss Payments와 사람의 컨설팅은 초기 기능 범위에서 제외합니다. AWS S3에 개인 자료를 보관하거나 PostgreSQL에 개인 자소서·지원 상태를 저장하는 이전 구성은 적용하지 않습니다.

저장소는 GitLab입니다. CI/CD 실행기와 배포 연결은 해당 환경에 맞추며 GitHub Actions 사용을 전제로 하지 않습니다.

- [시스템 구성](system-architecture.md)
- [AI 개발 계획](ai-development.md)
