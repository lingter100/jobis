# 커밋 컨벤션

[Conventional Commits](https://www.conventionalcommits.org/ko/v1.0.0/)를 기반으로 하고, 제목은 한국어로 씁니다.

## 형식

```
<type>(<scope>): <subject>

<body>

<footer>
```

```
feat(api): 회원 가입 API 구현

이메일 중복 검사와 비밀번호 해시 저장을 포함한다.
소셜 로그인은 별도 이슈에서 진행한다.

Refs: S15P31B103-42
```

## type

| type | 사용 시점 |
| --- | --- |
| `feat` | 사용자에게 보이는 기능 추가·변경 |
| `fix` | 버그 수정 |
| `docs` | 문서만 변경 |
| `style` | 포맷·세미콜론 등 동작에 영향 없는 코드 스타일 변경 |
| `refactor` | 동작 변화 없는 코드 구조 개선 |
| `perf` | 성능 개선 |
| `test` | 테스트 추가·수정 |
| `build` | 빌드 설정, 의존성 변경 (Gradle, package.json, pyproject 등) |
| `ci` | CI/CD 설정 변경 |
| `chore` | 그 외 잡무 (설정 파일, 스크립트 등 제품 코드가 아닌 변경) |
| `revert` | 이전 커밋 되돌리기 |

## scope (필수)

변경이 일어난 **영역**입니다. 아래 목록 중 하나만 씁니다.

| scope | 영역 |
| --- | --- |
| `web` | `apps/web` |
| `desktop` | `apps/desktop` |
| `api` | `services/api` |
| `ai` | `services/ai` |
| `runner` | `services/runner` |
| `infra` | `infra/`, 배포·인프라 설정 |
| `repo` | 저장소 공통 설정 (루트 설정 파일, hook, AI 지침, `docs/conventions`, `docs/adr`) |
| `project` | 기획·공통 문서 (`docs/` 기획 문서, 발표·제출 자료) |

여러 영역을 건드린다면 **커밋을 나눕니다.** 나눌 수 없는 공통 변경만 `repo`를 사용합니다.

## subject

- 한국어, **명사형으로 끝냅니다.** (`~ 구현`, `~ 추가`, `~ 수정`, `~ 제거`, `~ 개선`, `~ 반영`)
- 마침표를 붙이지 않습니다.
- 50자 이내를 권장합니다.
- 무엇을 했는지가 드러나게 씁니다. `수정`, `작업`, `update`처럼 내용 없는 제목은 금지합니다.

| 좋음 | 나쁨 |
| --- | --- |
| `fix(web): 자소서 저장 시 글자 수 초기화 오류 수정` | `fix: 버그 수정` |
| `feat(ai): 채용공고 PDF 텍스트 추출 추가` | `feat(ai): 기능 추가함.` |
| `build(api): Spring Boot 3.5로 업그레이드` | `chore(api): update` |

## body (선택)

- 제목만으로 부족할 때 **무엇을, 왜** 바꿨는지 씁니다. 어떻게는 코드가 보여줍니다.
- 제목과 한 줄 띄우고, 한 줄 72자 내외로 줄바꿈합니다.

## footer (선택)

| 항목 | 형식 |
| --- | --- |
| Jira 이슈 | `Refs: S15P31B103-42` |
| 호환성을 깨는 변경 | `BREAKING CHANGE: <설명>` (제목의 scope 뒤에 `!`도 표기. 예: `feat(api)!: ...`) |
| 공동 작업자 | `Co-Authored-By: 이름 <email>` |

## 예외

다음 메시지는 형식 검사를 건너뜁니다: `Merge ...`, `Revert "..."`(git 자동 생성), `fixup!`·`squash!`·`amend!` 커밋.

## 커밋 단위

- 하나의 커밋은 하나의 논리적 변경만 담습니다. 리팩터링과 기능 추가를 섞지 않습니다.
- 빌드·테스트가 깨진 상태로 커밋하지 않습니다.
- 비밀 정보(`.env`, API 키, 인증서)는 절대 커밋하지 않습니다.
